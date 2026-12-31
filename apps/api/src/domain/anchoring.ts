import { createHash } from "node:crypto";
import type { MetadataAnchorReceipt } from "@plataforma/cardano";
import { MAQUINA_ANCLAJE } from "@plataforma/shared";
import { createId } from "../db/id.js";
import type { Database, OnChainEventRow, OnChainEventType } from "../db/types.js";
import { Sentry } from "../instrumentation.js";
import { anchorPort, anchorPortListo } from "../lib/anchor.js";
import { db } from "../lib/db.js";
import { type Expression, type ExpressionBuilder, type SqlBool, sql } from "../lib/kysely.js";
import type { Ejecutor } from "../platform/audit.js";
import { transicionar } from "../platform/transicion.js";
import { enVuelo, estaEnVuelo, losQueEstanEnVuelo } from "./en-vuelo.js";

export function commitmentOf(payload: Record<string, string | number>): string {
  const canonico = JSON.stringify(payload, Object.keys(payload).sort());
  return createHash("sha256").update(canonico).digest("hex");
}

/**
 * El `EVIDENCE_ANCHOR` que cubre una evidencia. Un lote se ancla una vez, con el bundle en
 * `referenceId` y solo su primer archivo en `evidenceId`, y los bundles de un stage son
 * acumulativos: gana el de `loteId` si se pide, después uno con TXID y después el más viejo.
 */
export function anclajeDeLaEvidencia(evidenceId: Expression<string>, loteId?: string) {
  let anclajes = db
    .selectFrom("OnChainEvent as anclaje")
    .select("anclaje.id")
    .where("anclaje.eventType", "=", "EVIDENCE_ANCHOR")
    .where((eb) =>
      eb.or([
        eb("anclaje.evidenceId", "=", evidenceId),
        eb(
          "anclaje.referenceId",
          "in",
          eb
            .selectFrom("EvidenceBundleItem")
            .select("EvidenceBundleItem.bundleId")
            .where("EvidenceBundleItem.evidenceId", "=", evidenceId)
        )
      ])
    );

  if (loteId) anclajes = anclajes.orderBy(sql`anclaje.referenceId = ${loteId}`, "desc");

  return anclajes.orderBy(sql`anclaje.txid is null`).orderBy("anclaje.createdAt", "asc").limit(1);
}

export type AnclajeInput = {
  projectId: string;
  eventType: OnChainEventType;
  commitment: string;
  reference: string;
  stageId?: string | null;
  evidenceId?: string | null;
};

const RECLAMO_VENCIDO_MS = 10 * 60_000;

/**
 * El próximo `eventIndex` del stage, calculado **en la misma sentencia** que inserta el evento:
 * SQLite tiene un solo escritor, así que dos inserciones a la vez no pueden leer el mismo máximo y
 * chocar contra `(stageId, eventIndex)` (AUDITORIA-2026-12-01 H1).
 */
export function siguienteIndice(stageId: string | null) {
  if (stageId === null) return sql<number>`0`;
  return sql<number>`(select coalesce(max(${sql.ref("eventIndex")}), -1) + 1 from ${sql.table("OnChainEvent")} where ${sql.ref("stageId")} = ${stageId})`;
}

function eventoPendiente(input: AnclajeInput) {
  const ahora = new Date();
  const stageId = input.stageId ?? null;

  return {
    id: createId(),
    projectId: input.projectId,
    stageId,
    evidenceId: input.evidenceId ?? null,
    referenceId: input.reference,
    eventIndex: siguienteIndice(stageId),
    eventType: input.eventType,
    fromState: null,
    toState: null,
    commitment: input.commitment,
    status: "Pending",
    txid: null,
    network: null,
    outputRef: null,
    blockTimestamp: null,
    createdAt: ahora,
    updatedAt: ahora
  } as const;
}

/** El evento, sin enviarlo y sin ejecutar: entra solo si se cumple `condicion` al correr la sentencia. */
function declararDonde(
  ejecutor: Ejecutor,
  input: AnclajeInput,
  condicion: (eb: ExpressionBuilder<Database, never>) => Expression<SqlBool>
) {
  const valores = eventoPendiente(input);
  const columnas = Object.keys(valores) as (keyof typeof valores)[];
  return ejecutor
    .insertInto("OnChainEvent")
    .columns(columnas)
    .expression(
      ejecutor
        .selectNoFrom((eb) =>
          columnas.map((c) =>
            c === "eventIndex" ? valores.eventIndex.as(c) : eb.val(valores[c]).as(c)
          )
        )
        .where(condicion)
    )
    .returningAll();
}

/**
 * Para un `enLote`: el evento nace con la escritura que lo causa, y si el proceso se corta antes de
 * enviarlo lo retoma el barrido. Entra solo si la sentencia anterior cambió una fila; después, `enviar`.
 */
export const declararSiGano = (ejecutor: Ejecutor, input: AnclajeInput) =>
  declararDonde(ejecutor, input, () => sql<SqlBool>`changes() = 1`);

export async function anchorCommitmentEvent(input: AnclajeInput): Promise<OnChainEventRow> {
  const evento = await db
    .insertInto("OnChainEvent")
    .values(eventoPendiente(input))
    .returningAll()
    .executeTakeFirstOrThrow();

  return enviar(evento, input);
}

// INSERT condicional: lo gana quien no encuentra otro anclaje vivo; un Pending sin TXID vencido no bloquea.
export async function anclarEvidenciaUnaVez(
  input: AnclajeInput & { evidenceId: string }
): Promise<{ evento: OnChainEventRow; nuevo: boolean }> {
  const vivo = (eb: ExpressionBuilder<Database, "OnChainEvent">) =>
    eb.and([
      eb.or([
        eb("OnChainEvent.evidenceId", "=", input.evidenceId),
        eb(
          "OnChainEvent.referenceId",
          "in",
          eb
            .selectFrom("EvidenceBundleItem")
            .select("EvidenceBundleItem.bundleId")
            .where("EvidenceBundleItem.evidenceId", "=", input.evidenceId)
        )
      ]),
      eb.or([
        eb("OnChainEvent.txid", "is not", null),
        eb("OnChainEvent.id", "in", losQueEstanEnVuelo()),
        eb.and([
          eb("OnChainEvent.status", "=", "Pending"),
          eb("OnChainEvent.createdAt", ">=", new Date(Date.now() - RECLAMO_VENCIDO_MS))
        ])
      ])
    ]);

  const reclamado = await declararDonde(db, input, (eb) =>
    eb.not(eb.exists(eb.selectFrom("OnChainEvent").select("id").where(vivo)))
  ).executeTakeFirst();

  if (!reclamado) {
    const existente = await db
      .selectFrom("OnChainEvent")
      .selectAll()
      .where(vivo)
      .orderBy(sql`txid is null`)
      .orderBy("createdAt", "desc")
      .executeTakeFirstOrThrow();
    return { evento: existente, nuevo: false };
  }

  return { evento: await enviar(reclamado, input), nuevo: true };
}

/**
 * Los anclajes por commitment que no tienen otro camino de vuelta (AUDITORIA-2026-12-01 H10, H11):
 * la evidencia y los documentos se reintentan con `anclarEvidenciaUnaVez`, y las transiciones con
 * `sincronizarHilo`.
 */
export const REANCLABLES = [
  "INVITATION_ACCEPTED",
  "CONTRACT_DOCUMENT",
  "PAYMENT_RELEASE",
  "DOSSIER_SIGNATURE"
] as const satisfies readonly OnChainEventType[];
export type Reanclable = (typeof REANCLABLES)[number];

// `Failed`, o declarado sin TXID y sin que nadie lo toque hace más que el vencimiento.
function reanclable(eb: ExpressionBuilder<Database, "OnChainEvent">, ahora: Date) {
  return eb.and([
    eb("OnChainEvent.eventType", "in", REANCLABLES),
    eb("OnChainEvent.txid", "is", null),
    eb.or([
      eb("OnChainEvent.status", "=", "Failed"),
      eb.and([
        eb("OnChainEvent.status", "=", "Pending"),
        eb("OnChainEvent.updatedAt", "<", new Date(ahora.getTime() - RECLAMO_VENCIDO_MS))
      ])
    ])
  ]);
}

/**
 * Vuelve a anclar un evento reanclable con el commitment que ya guardó. El reclamo es el `UPDATE`: lo
 * gana uno solo y deja el evento declarado con `updatedAt` de ahora, así nadie más lo toma hasta que
 * venza. `null` si no había nada que reanclar, lo tomó otro o el puerto está apagado.
 */
export async function reanclar(eventId: string): Promise<OnChainEventRow | null> {
  if ((await anchorPortListo()).mode === "disabled" || estaEnVuelo(eventId)) return null;

  const ahora = new Date();
  const reclamado = await transicionar(db, "OnChainEvent", eventId, MAQUINA_ANCLAJE.reclamar, {
    updatedAt: ahora
  })
    .where((eb) => reanclable(eb, ahora))
    .returningAll()
    // Un reanclable siempre nació por `anchorCommitmentEvent`, con su commitment y su referencia.
    .$narrowType<{ commitment: string; referenceId: string }>()
    .executeTakeFirst();
  if (!reclamado) return null;

  return enviar(reclamado, {
    projectId: reclamado.projectId,
    eventType: reclamado.eventType,
    commitment: reclamado.commitment,
    reference: reclamado.referenceId
  });
}

/** Reancla el evento de `eventType` de esa referencia, si quedó sin anclar (firmar o liberar de nuevo). */
export async function reanclarDe(eventType: Reanclable, referenceId: string): Promise<void> {
  const evento = await db
    .selectFrom("OnChainEvent")
    .select("id")
    .where("eventType", "=", eventType)
    .where("referenceId", "=", referenceId)
    .where((eb) => reanclable(eb, new Date()))
    .executeTakeFirst();
  if (evento) await reanclar(evento.id);
}

export interface Reanclado {
  eventId: string;
  txid: string;
}

/** El barrido de `POST /evidence/reconcile`: en serie, y uno que falla no corta la tanda. */
export async function reanclarVencidos(limite = 20): Promise<Reanclado[]> {
  const candidatos = await db
    .selectFrom("OnChainEvent")
    .select("id")
    .where((eb) => reanclable(eb, new Date()))
    .orderBy("createdAt", "asc")
    .limit(limite)
    .execute();

  const reanclados: Reanclado[] = [];
  for (const { id } of candidatos) {
    const evento = await reanclar(id);
    if (evento?.txid) reanclados.push({ eventId: evento.id, txid: evento.txid });
  }
  return reanclados;
}

/** Envía un evento ya declarado. No tira: si el puerto falla, el evento queda `Failed`. */
export const enviar = (evento: OnChainEventRow, input: AnclajeInput): Promise<OnChainEventRow> =>
  enVuelo([evento.id], () => enviarCommitment(evento, input));

/**
 * El evento, confirmado si la cadena ya lo tiene. Solo le pregunta al simulador, que contesta en el acto:
 * en una red real el bloque tarda ~20 s y preguntar recién enviada cuesta 1 o 2 s por anclaje para nada.
 * Ahí lo confirma la lectura siguiente (D-077; medido en SPEC-804, EFF-CONF).
 */
export async function confirmarRecienEnviado(
  evento: OnChainEventRow,
  txid: string
): Promise<OnChainEventRow> {
  const puerto = anchorPort();
  if (puerto.mode !== "simulated") return evento;
  try {
    const blockTimestamp = await puerto.confirmedAt(txid);
    if (blockTimestamp === null) return evento;
    return await transicionar(db, "OnChainEvent", evento.id, MAQUINA_ANCLAJE.confirmar, {
      blockTimestamp: new Date(blockTimestamp),
      updatedAt: new Date()
    })
      .returningAll()
      .executeTakeFirstOrThrow();
  } catch (error) {
    console.error("[anchor] la confirmación falló — el anclaje ya está guardado", {
      eventId: evento.id,
      error
    });
    return evento;
  }
}

async function enviarCommitment(
  evento: OnChainEventRow,
  input: AnclajeInput
): Promise<OnChainEventRow> {
  let recibo: MetadataAnchorReceipt;
  try {
    recibo = await (await anchorPortListo()).anchorCommitment({
      sha256: input.commitment,
      reference: input.reference
    });
  } catch (error) {
    console.error("[anchor] el anclaje del commitment falló", { eventId: evento.id, error });
    Sentry.captureException(error, {
      tags: { area: "anchor" },
      extra: { eventId: evento.id, eventType: input.eventType }
    });
    return await transicionar(db, "OnChainEvent", evento.id, MAQUINA_ANCLAJE.fallar, {
      updatedAt: new Date()
    })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  const anclado = await db
    .updateTable("OnChainEvent")
    // El recibo pone el TXID sin cambiar el estado: sale `Pending` y lo confirma el bloque.
    .set({ txid: recibo.txid, network: anchorPort().network, updatedAt: new Date() })
    .where("id", "=", evento.id)
    .returningAll()
    .executeTakeFirstOrThrow();

  return confirmarRecienEnviado(anclado, recibo.txid);
}
