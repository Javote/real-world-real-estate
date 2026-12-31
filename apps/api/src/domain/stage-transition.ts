import { createHash } from "node:crypto";
import type { AnchorReceipt } from "@plataforma/cardano";
import {
  type AuditAction,
  buildStageDatum,
  canTransition,
  evidenciaSinAtribuir,
  firmantesDeLaEtapaSchema,
  MAQUINA_ANCLAJE,
  merkleRoot,
  politicaDeLaEtapa,
  refToHex,
  STAGE_TRANSITION_ERRORS,
  type StageDatum,
  type StageDatumSource,
  type StagePolicy,
  type StageState
} from "@plataforma/shared";
import { createId } from "../db/id.js";
import type {
  Database,
  StageState as DbStageState,
  OnChainEventRow,
  OnChainEventType,
  StageRow
} from "../db/types.js";
import { Sentry } from "../instrumentation.js";
import { anchorPort, anchorPortListo } from "../lib/anchor.js";
import { db, enLote } from "../lib/db.js";
import { type ExpressionBuilder, sql } from "../lib/kysely.js";
import { transicionar } from "../platform/transicion.js";
import { writeAuditLog } from "../utils/audit.js";
import { confirmarRecienEnviado, siguienteIndice } from "./anchoring.js";
import { enVuelo, estaEnVuelo } from "./en-vuelo.js";
import { notifyProjectDevelopers, notifyProjectInvestors } from "./notify.js";

function filaDeEvento(input: {
  projectId: string;
  stageId: string;
  eventType: OnChainEventType;
  fromState: StageState | null;
  toState: StageState;
}) {
  const now = new Date();
  return {
    id: createId(),
    projectId: input.projectId,
    stageId: input.stageId,
    eventIndex: siguienteIndice(input.stageId),
    eventType: input.eventType,
    fromState: input.fromState,
    toState: input.toState,
    commitment: null,
    status: "Pending",
    txid: null,
    outputRef: null,
    blockTimestamp: null,
    createdAt: now,
    updatedAt: now
  } as const;
}

async function recordOnChainEvent(input: Parameters<typeof filaDeEvento>[0]) {
  return db
    .insertInto("OnChainEvent")
    .values(filaDeEvento(input))
    .returningAll()
    .executeTakeFirstOrThrow();
}

function toDatumSource(stage: StageRow, evidenceRoot: string) {
  return {
    id: stage.id,
    projectId: stage.projectId,
    sequenceOrder: stage.sequenceOrder,
    validationCritical: Boolean(stage.validationCritical),
    state: stage.state,
    evidenceRoot,
    completedAt: stage.certifiedAt ? new Date(stage.certifiedAt).getTime() : 0
  };
}

/**
 * El datum de una etapa. Si tiene fila en `StagePolicy`, su hilo es v2 y el datum lleva la política,
 * con el operador donde no se configuró otra cosa (D-112). Se llama adentro del `try` del anclaje:
 * sin operador (anclaje inhabilitado) la política no cierra y el evento queda `Failed`, como todo
 * anclaje que no sale.
 */
async function datumDe(
  stage: StageRow,
  fuente: StageDatumSource,
  operador: string | null
): Promise<StageDatum> {
  const policy = await politicaDe(stage, operador);
  return buildStageDatum(policy ? { ...fuente, policy } : fuente);
}

/** La política del hilo v2 de la etapa, o `null` si su hilo es v1 (sin fila en `StagePolicy`). */
async function politicaDe(stage: StageRow, operador: string | null): Promise<StagePolicy | null> {
  const politica = await db
    .selectFrom("StagePolicy")
    .select(["signers", "deadline"])
    .where("stageId", "=", stage.id)
    .executeTakeFirst();
  if (!politica) return null;
  return politicaDeLaEtapa(
    firmantesDeLaEtapaSchema.parse(JSON.parse(politica.signers)),
    operador ?? "",
    { weightBps: stage.weightBps, deadline: politica.deadline }
  );
}

/**
 * Si el hilo puede dar hoy el paso a `hacia`: el operador firma solo, o por el respaldo con el plazo
 * vencido (D-112). Sin anclaje no hay hilo que proteger, y la transición sigue como siempre.
 */
async function elHiloPuedeAvanzar(stage: StageRow, hacia: StageState): Promise<boolean> {
  const puerto = await anchorPortListo();
  if (puerto.operatorKeyHash === null) return true;
  const politica = await politicaDe(stage, puerto.operatorKeyHash);
  return politica === null || (await puerto.firmaElOperador(politica, hacia));
}

const sha256Pair = (a: string, b: string) =>
  createHash("sha256")
    .update(Buffer.from(a + b, "hex"))
    .digest("hex");

async function crearBundle(stage: StageRow, actorUserId: string): Promise<string | null> {
  const evidencias = await db
    .selectFrom("Evidence")
    .select(["id", "sha256Hash"])
    .where("stageId", "=", stage.id)
    .orderBy("uploadedAt", "asc")
    .execute();

  if (evidencias.length === 0) return null;

  const root = merkleRoot(
    evidencias.map((e) => e.sha256Hash),
    sha256Pair
  );

  if ((await rootDelStage(stage.id)) === root) return root;

  const bundleId = createId();
  await db
    .insertInto("EvidenceBundle")
    .values({
      id: bundleId,
      projectId: stage.projectId,
      stageId: stage.id,
      commitmentHash: root,
      createdById: actorUserId,
      createdAt: new Date()
    })
    .execute();

  await db
    .insertInto("EvidenceBundleItem")
    .values(
      evidencias.map((e) => ({
        bundleId,
        evidenceId: e.id,
        sha256Hash: e.sha256Hash
      }))
    )
    .execute();

  return root;
}

async function rootDelStage(stageId: string): Promise<string> {
  const bundle = await db
    .selectFrom("EvidenceBundle")
    .select("commitmentHash")
    .where("stageId", "=", stageId)
    .orderBy("createdAt", "desc")
    .limit(1)
    .executeTakeFirst();

  return bundle?.commitmentHash ?? "";
}

export function ultimoBundlePorStage(eb: ExpressionBuilder<Database, keyof Database>) {
  return eb
    .selectFrom("EvidenceBundle as ultimo")
    .selectAll("ultimo")
    .where(({ exists, selectFrom, not }) =>
      not(
        exists(
          selectFrom("EvidenceBundle as masNuevo")
            .select("masNuevo.id")
            .whereRef("masNuevo.stageId", "=", "ultimo.stageId")
            .whereRef("masNuevo.createdAt", ">", "ultimo.createdAt")
        )
      )
    )
    .as("EvidenceBundle");
}

export async function cabezaDelHilo(stageId: string): Promise<string | null> {
  const ultimo = await db
    .selectFrom("OnChainEvent")
    .select("outputRef")
    .where("stageId", "=", stageId)
    // El índice es compartido con los anclajes por metadata: el hilo son solo los eventos con outputRef.
    .where("outputRef", "is not", null)
    .orderBy("eventIndex", "desc")
    .limit(1)
    .executeTakeFirst();

  return ultimo?.outputRef ?? null;
}

const anchorEvent = (
  event: OnChainEventRow,
  stage: StageRow,
  previous: StageRow | null
): Promise<OnChainEventRow> => enVuelo([event.id], () => anclarEnElHilo(event, stage, previous));

async function anclarEnElHilo(
  event: OnChainEventRow,
  stage: StageRow,
  previous: StageRow | null
): Promise<OnChainEventRow> {
  // Idempotente: un evento que ya tiene TXID no se vuelve a anclar (regla 8).
  if (event.txid) return event;

  const root = await rootDelStage(stage.id);
  const commitment = stage.state === "Completed" && root !== "" ? root : null;

  let receipt: AnchorReceipt;
  try {
    const puerto = await anchorPortListo();
    const operador = puerto.operatorKeyHash;
    receipt =
      previous === null
        ? await puerto.openThread({
            datum: await datumDe(stage, toDatumSource(stage, ""), operador)
          })
        : await puerto.advanceThread({
            outputRef: (await cabezaDelHilo(stage.id)) ?? "",
            previous: await datumDe(
              previous,
              toDatumSource(previous, previous.state === "Completed" ? root : ""),
              operador
            ),
            next: await datumDe(
              stage,
              toDatumSource(stage, stage.state === "Completed" ? root : ""),
              operador
            )
          });
  } catch (error) {
    console.error("[anchor] el anclaje falló", { eventId: event.id, error });
    Sentry.captureException(error, {
      tags: { area: "anchor" },
      extra: { eventId: event.id, stageId: stage.id }
    });

    return await transicionar(db, "OnChainEvent", event.id, MAQUINA_ANCLAJE.fallar, {
      updatedAt: new Date()
    })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  const evento = await db
    .updateTable("OnChainEvent")
    // El recibo pone el TXID sin cambiar el estado: sale `Pending` y lo confirma el bloque.
    .set({
      txid: receipt.txid,
      network: anchorPort().network,
      outputRef: receipt.outputRef,
      commitment,
      updatedAt: new Date()
    })
    .where("id", "=", event.id)
    .returningAll()
    .executeTakeFirstOrThrow();

  return confirmarRecienEnviado(evento, receipt.txid);
}

/** Lo que tarda un anclaje en vuelo antes de que otro pueda reclamar su evento para reintentarlo. */
export const RECLAMO_DEL_HILO_MS = 2 * 60_000;

export interface EventoSincronizado {
  eventId: string;
  txid: string;
  outputRef: string;
}

/** Las transiciones del stage que todavía no tienen su lugar en el hilo, en orden. */
function transicionesSinHilo(stageId: string) {
  return db
    .selectFrom("OnChainEvent")
    .selectAll()
    .where("stageId", "=", stageId)
    .where("eventType", "=", "STAGE_TRANSITION")
    .where("outputRef", "is", null)
    .orderBy("eventIndex", "asc")
    .execute();
}

/**
 * Pone al día el hilo de un stage con el registro (AUDITORIA-2026-12-01 H2, H3): recorre en orden de
 * `eventIndex` las transiciones sin `outputRef` y, contra la cabeza viva en la cadena, **adopta** la
 * que ya salió (la cabeza está en su `toState`) o **ancla** la que no (la cabeza está en su
 * `fromState`). Se frena en la primera que no puede resolver. No mintea: abrir un hilo es de
 * `retryStageMint`. Devuelve si quedó al día y qué eventos ganaron TXID.
 */
export async function sincronizarHilo(
  stageId: string
): Promise<{ alDia: boolean; sincronizados: EventoSincronizado[] }> {
  const sincronizados: EventoSincronizado[] = [];
  const puerto = await anchorPortListo();
  if (puerto.mode === "disabled") return { alDia: false, sincronizados };

  for (const evento of await transicionesSinHilo(stageId)) {
    if (estaEnVuelo(evento.id)) return { alDia: false, sincronizados };
    const vivo = await puerto.findLiveThread(refToHex(stageId));
    if (!vivo) return { alDia: false, sincronizados };

    if (vivo.datum.state === evento.toState) {
      // Ya salió y no se escribió: se adopta, solo si nadie la escribió en el medio.
      const txid = vivo.outputRef.replace(/#.*$/, "");
      const escrito = await transicionar(db, "OnChainEvent", evento.id, MAQUINA_ANCLAJE.reclamar, {
        txid,
        outputRef: vivo.outputRef,
        network: puerto.network,
        updatedAt: new Date()
      })
        .where("txid", "is", null)
        .where("outputRef", "is", null)
        .executeTakeFirst();
      if (Number(escrito.numUpdatedRows) === 0) return { alDia: false, sincronizados };
      sincronizados.push({ eventId: evento.id, txid, outputRef: vivo.outputRef });
      continue;
    }

    if (vivo.datum.state !== evento.fromState) return { alDia: false, sincronizados };

    // No salió: se ancla, si se gana el reclamo. Un anclaje en vuelo no se pisa.
    const reclamado = await transicionar(db, "OnChainEvent", evento.id, MAQUINA_ANCLAJE.reclamar, {
      updatedAt: new Date()
    })
      .where("outputRef", "is", null)
      .where((eb) =>
        eb.or([
          eb("status", "=", "Failed"),
          eb("updatedAt", "<", new Date(Date.now() - RECLAMO_DEL_HILO_MS))
        ])
      )
      .executeTakeFirst();
    if (Number(reclamado.numUpdatedRows) === 0) return { alDia: false, sincronizados };

    const stage = await db
      .selectFrom("Stage")
      .selectAll()
      .where("id", "=", stageId)
      .executeTakeFirstOrThrow();
    // Completar siempre escribe `certifiedAt` y `certifiedById`, y `crearBundle` devuelve el acta
    // vigente si ya existe: el root es el mismo que el de la transición original.
    const completa = evento.toState === "Completed";
    const root = completa ? ((await crearBundle(stage, stage.certifiedById!)) ?? "") : "";

    let recibo: AnchorReceipt;
    try {
      const next = await datumDe(
        stage,
        {
          ...toDatumSource(stage, root),
          state: evento.toState as StageState,
          completedAt: completa ? new Date(stage.certifiedAt!).getTime() : 0
        },
        puerto.operatorKeyHash
      );
      recibo = await enVuelo([evento.id], () =>
        puerto.advanceThread({ outputRef: vivo.outputRef, previous: vivo.datum, next })
      );
    } catch (error) {
      console.error("[anchor] la sincronización del hilo falló", { eventId: evento.id, error });
      Sentry.captureException(error, {
        tags: { area: "anchor" },
        extra: { eventId: evento.id, stageId }
      });
      await transicionar(db, "OnChainEvent", evento.id, MAQUINA_ANCLAJE.fallar, {
        updatedAt: new Date()
      }).execute();
      return { alDia: false, sincronizados };
    }

    await db
      .updateTable("OnChainEvent")
      .set({
        txid: recibo.txid,
        outputRef: recibo.outputRef,
        network: puerto.network,
        commitment: root || null,
        updatedAt: new Date()
      })
      .where("id", "=", evento.id)
      .execute();
    sincronizados.push({ eventId: evento.id, txid: recibo.txid, outputRef: recibo.outputRef });
  }

  return { alDia: true, sincronizados };
}

/** Un stage con hilo cuyo registro va adelante: alguna transición sin lugar en el hilo. */
async function hiloAtrasado(stageId: string): Promise<boolean> {
  if ((await anchorPortListo()).mode === "disabled") return false;
  if ((await cabezaDelHilo(stageId)) === null) return false;
  return (await transicionesSinHilo(stageId)).length > 0;
}

export type TransitionFailure =
  | { ok: false; status: 404; code: "STAGE_NOT_FOUND" }
  | { ok: false; status: 409; code: "STAGE_TRANSITION_INVALID"; from: StageState; to: StageState }
  | { ok: false; status: 409; code: "STAGE_EVIDENCE_REQUIRED" }
  | { ok: false; status: 409; code: "STAGE_EVIDENCE_UNATTRIBUTED" }
  | { ok: false; status: 409; code: "STAGE_THREAD_BEHIND" }
  | { ok: false; status: 409; code: "STAGE_POLICY_DEADLINE_NOT_REACHED" };

export type TransitionResult =
  | { ok: true; stage: StageRow; anchor: OnChainEventRow }
  | TransitionFailure;

export async function transitionStage(input: {
  stageId: string;
  to: DbStageState;
  actorUserId: string;
  note?: string;
  auditAction?: AuditAction;
}): Promise<TransitionResult> {
  const existing = await db
    .selectFrom("Stage")
    .selectAll()
    .where("id", "=", input.stageId)
    .executeTakeFirst();

  if (!existing) return { ok: false, status: 404, code: "STAGE_NOT_FOUND" };

  if (!canTransition(existing.state, input.to)) {
    return {
      ok: false,
      status: 409,
      code: STAGE_TRANSITION_ERRORS.invalid,
      from: existing.state,
      to: input.to
    };
  }

  if (input.to === "Completed" && existing.validationCritical) {
    const evidencias = await db
      .selectFrom("Evidence")
      .select(["id", "authoritative", "issuingAuthority"])
      .where("stageId", "=", existing.id)
      .execute();

    if (evidencias.length === 0) {
      return { ok: false, status: 409, code: STAGE_TRANSITION_ERRORS.evidenceRequired };
    }

    if (evidencias.some(evidenciaSinAtribuir)) {
      return { ok: false, status: 409, code: STAGE_TRANSITION_ERRORS.evidenceUnattributed };
    }
  }

  // Antes de escribir: si la política pide firmas que el operador todavía no puede poner, la
  // transición no entra. Escribirla dejaría el registro adelante de la cadena hasta el plazo.
  if (!(await elHiloPuedeAvanzar(existing, input.to))) {
    return { ok: false, status: 409, code: STAGE_TRANSITION_ERRORS.deadlineNotReached };
  }

  // El hilo va como mucho un evento atrás del registro, y ese evento existe: si quedó más atrás (un
  // anclaje Failed o en vuelo), primero se pone al día, y si no se puede, la transición espera.
  if (await hiloAtrasado(existing.id)) {
    const { alDia } = await sincronizarHilo(existing.id);
    if (!alDia) return { ok: false, status: 409, code: STAGE_TRANSITION_ERRORS.threadBehind };
  }

  const ahora = new Date();
  const certificacion =
    input.to === "Completed" ? { certifiedAt: ahora, certifiedById: input.actorUserId } : {};

  // Un solo lote: el CAS sobre el stage y su evento. El evento entra solo si el CAS ganó, y si el
  // evento no entra el CAS se deshace con él: no hay stage avanzado sin su evento (AUDITORIA H1).
  const fila = filaDeEvento({
    projectId: existing.projectId,
    stageId: existing.id,
    eventType: "STAGE_TRANSITION",
    fromState: existing.state,
    toState: input.to
  });
  const columnas = Object.keys(fila) as (keyof typeof fila)[];
  const [[stage], [evento]] = await enLote(
    db
      .updateTable("Stage")
      // El único escritor de `Stage.state`: `canTransition` ya validó el par, y el CAS lo fija.
      .set({ state: input.to, updatedAt: ahora, ...certificacion })
      .where("id", "=", input.stageId)
      // Compare-and-set: si otra transición ganó en el medio, esta no escribe.
      .where("state", "=", existing.state)
      .returningAll(),
    db
      .insertInto("OnChainEvent")
      .columns(columnas)
      .expression(
        db
          .selectNoFrom((eb) =>
            columnas.map((c) =>
              c === "eventIndex" ? fila.eventIndex.as(c) : eb.val(fila[c]).as(c)
            )
          )
          .where(sql<number>`changes()`, "=", 1)
      )
      .returningAll()
  );

  if (!stage) {
    return {
      ok: false,
      status: 409,
      code: STAGE_TRANSITION_ERRORS.invalid,
      from: existing.state,
      to: input.to
    };
  }

  if (input.to === "Completed") {
    await crearBundle(stage, input.actorUserId);
  }

  // Con el CAS ganado, el evento entró en el mismo lote.
  const anchor = await anchorEvent(evento!, stage, existing);

  await writeAuditLog({
    actorUserId: input.actorUserId,
    action: input.auditAction ?? "CHANGE_STAGE_STATE",
    entityType: "Stage",
    entityId: stage.id,
    metadata: {
      from: existing.state,
      to: input.to,
      txid: anchor.txid,
      ...(input.note ? { note: input.note } : {})
    }
  });
  await avisarDelFallo(stage);

  return { ok: true, stage, anchor };
}

/** Lo que resolvió el certifier: al developer siempre, y al comprador cuando la etapa queda completa. */
async function avisarDelFallo(stage: StageRow): Promise<void> {
  if (stage.state !== "Observed" && stage.state !== "Completed") return;
  const aviso = {
    category: "stage",
    titleKey:
      stage.state === "Completed"
        ? "notifications.stage.completed"
        : "notifications.stage.observed",
    params: { stageId: stage.id, stageName: stage.name }
  } as const;
  await notifyProjectDevelopers(stage.projectId, aviso);
  if (stage.state === "Completed") await notifyProjectInvestors(stage.projectId, aviso);
}

export type RetryMintFailure =
  | { ok: false; status: 404; code: "STAGE_NOT_FOUND" | "STAGE_CREATED_EVENT_NOT_FOUND" }
  | {
      ok: false;
      status: 409;
      code:
        | "STAGE_ALREADY_ADVANCED"
        | "THREAD_ALREADY_OPEN"
        | "THREAD_ALREADY_ON_CHAIN"
        | "STAGE_THREAD_BEHIND";
    };

export type RetryMintResult =
  | { ok: true; stage: StageRow; anchor: OnChainEventRow }
  | RetryMintFailure;

/**
 * `retry-anchor`: con el hilo abierto, lo pone al día con `sincronizarHilo` y devuelve el último
 * anclaje que resolvió; sin hilo, reintenta el mint, que solo es honesto en `Pending`.
 */
export async function retryStageMint(stageId: string): Promise<RetryMintResult> {
  const stage = await db
    .selectFrom("Stage")
    .selectAll()
    .where("id", "=", stageId)
    .executeTakeFirst();
  if (!stage) return { ok: false, status: 404, code: "STAGE_NOT_FOUND" };

  if ((await cabezaDelHilo(stage.id)) !== null) {
    const { alDia, sincronizados } = await sincronizarHilo(stage.id);
    const ultimo = sincronizados.at(-1);
    if (ultimo) {
      const anchor = await db
        .selectFrom("OnChainEvent")
        .selectAll()
        .where("id", "=", ultimo.eventId)
        .executeTakeFirstOrThrow();
      return { ok: true, stage, anchor };
    }
    return alDia
      ? { ok: false, status: 409, code: "THREAD_ALREADY_OPEN" }
      : { ok: false, status: 409, code: STAGE_TRANSITION_ERRORS.threadBehind };
  }

  if (stage.state !== "Pending") {
    return { ok: false, status: 409, code: "STAGE_ALREADY_ADVANCED" };
  }

  if ((await anchorPortListo()).mode !== "disabled") {
    const hiloEnCadena = await anchorPort().findLiveThread(refToHex(stage.id));
    if (hiloEnCadena !== null) {
      return { ok: false, status: 409, code: "THREAD_ALREADY_ON_CHAIN" };
    }
  }

  const evento = await db
    .selectFrom("OnChainEvent")
    .selectAll()
    .where("stageId", "=", stage.id)
    .where("eventType", "=", "STAGE_CREATED")
    .orderBy("eventIndex", "asc")
    .limit(1)
    .executeTakeFirst();

  if (!evento) return { ok: false, status: 404, code: "STAGE_CREATED_EVENT_NOT_FOUND" };

  // El mint que espera su turno en la cola todavía no se ve en la cadena.
  if (estaEnVuelo(evento.id)) {
    return { ok: false, status: 409, code: STAGE_TRANSITION_ERRORS.threadBehind };
  }

  return enVuelo([evento.id], async () => {
    // Reintentar es reclamar: un mint `Failed` vuelve a `Pending` antes de salir de nuevo. Sin hilo, el
    // evento no tiene TXID y no puede estar `Confirmed`.
    const reclamado = await transicionar(db, "OnChainEvent", evento.id, MAQUINA_ANCLAJE.reclamar, {
      updatedAt: new Date()
    })
      .returningAll()
      .executeTakeFirstOrThrow();
    const anchor = await anchorEvent(reclamado, stage, null);
    return { ok: true, stage, anchor };
  });
}

export { anchorEvent, crearBundle, recordOnChainEvent, rootDelStage };
