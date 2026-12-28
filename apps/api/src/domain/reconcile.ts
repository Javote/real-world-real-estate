import type { AnchorPort } from "@plataforma/cardano";
import { MAQUINA_ANCLAJE, type StageState } from "@plataforma/shared";
import type { OnChainEventRow } from "../db/types.js";
import { anchorPortListo, anchorPortParaLeer } from "../lib/anchor.js";
import { db, type IdsDeProyectos } from "../lib/db.js";
import { sql } from "../lib/kysely.js";
import { transicionar } from "../platform/transicion.js";
import { RECLAMO_DEL_HILO_MS, sincronizarHilo, transitionStage } from "./stage-transition.js";

export interface ResultadoReconciliacion {
  revisados: number;
  confirmados: number;
}

export interface AlcanceReconciliacion {
  projectId?: string;
  /** Una subconsulta: el alcance se resuelve en el mismo viaje que lee los pendientes. */
  projectIds?: IdsDeProyectos;
  stageId?: string;
  evidenceId?: string;
  referenceId?: string;
}

const TOPE_POR_LECTURA = 5;

export async function reconciliarAnclajes(limite = 50): Promise<ResultadoReconciliacion> {
  return reconciliar(await anchorPortListo(), {}, limite);
}

export async function reconciliarParaLectura(alcance: AlcanceReconciliacion): Promise<void> {
  try {
    await reconciliar(await anchorPortParaLeer(), alcance, TOPE_POR_LECTURA);
  } catch (error) {
    console.error("[reconcile] la reconciliación por lectura falló", { alcance, error });
  }
}

async function reconciliar(
  puerto: AnchorPort,
  alcance: AlcanceReconciliacion,
  limite: number
): Promise<ResultadoReconciliacion> {
  if (puerto.mode === "disabled") return { revisados: 0, confirmados: 0 };

  let query = db
    .selectFrom("OnChainEvent")
    .select(["id", "txid"])
    .where("status", "=", "Pending")
    .where("txid", "is not", null)
    .$narrowType<{ txid: string }>();

  if (alcance.projectId) query = query.where("projectId", "=", alcance.projectId);
  if (alcance.projectIds) query = query.where("projectId", "in", alcance.projectIds);
  if (alcance.stageId) query = query.where("stageId", "=", alcance.stageId);
  if (alcance.evidenceId) query = query.where("evidenceId", "=", alcance.evidenceId);
  if (alcance.referenceId) query = query.where("referenceId", "=", alcance.referenceId);

  const pendientes = await query.orderBy("createdAt", "asc").limit(limite).execute();

  let confirmados = 0;

  // En serie y no con Promise.all: el proveedor tiene rate limit y un TXID que falla no corta la tanda.
  for (const evento of pendientes) {
    let blockTimestamp: number | null = null;
    try {
      blockTimestamp = await puerto.confirmedAt(evento.txid);
    } catch {
      continue;
    }

    if (blockTimestamp === null) continue;

    await transicionar(db, "OnChainEvent", evento.id, MAQUINA_ANCLAJE.confirmar, {
      blockTimestamp: new Date(blockTimestamp),
      updatedAt: new Date()
    }).execute();

    confirmados++;
  }

  return { revisados: pendientes.length, confirmados };
}

export interface HiloSospechoso {
  eventId: string;
  projectId: string;
  stageId: string;
  eventIndex: number;
  fromState: StageState | null;
  toState: StageState;
  status: OnChainEventRow["status"];
  createdAt: Date;
}

const TOPE_SOSPECHOSOS = 20;

export async function hilosSospechosos(limite = TOPE_SOSPECHOSOS): Promise<HiloSospechoso[]> {
  return (
    db
      .selectFrom("OnChainEvent")
      .select([
        "id as eventId",
        "projectId",
        "stageId",
        "eventIndex",
        "fromState",
        "toState",
        "status",
        "createdAt"
      ])
      .where("eventType", "=", "STAGE_TRANSITION")
      .where("txid", "is", null)
      .where("stageId", "is not", null)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom("OnChainEvent as siguiente")
            .select(sql.lit(1).as("one"))
            .whereRef("siguiente.stageId", "=", "OnChainEvent.stageId")
            .whereRef("siguiente.eventIndex", ">", "OnChainEvent.eventIndex")
        )
      )
      .orderBy("createdAt", "asc")
      .limit(limite)
      // Filtra `stageId is not null`, y una STAGE_TRANSITION siempre trae `toState`.
      .$narrowType<{ stageId: string; toState: StageState }>()
      .execute()
  );
}

export interface HiloReparado {
  eventId: string;
  txid: string;
  outputRef: string;
}

/**
 * Pone al día el hilo de cada stage que quedó atrás del registro: los de `hilosSospechosos` y los que
 * tienen una transición `Failed` o un anclaje en vuelo vencido. Cada stage pasa por `sincronizarHilo`,
 * que empareja por orden de `eventIndex` y no por estado (AUDITORIA-2026-12-01 H3), y ancla lo que
 * nunca salió. Un stage que falla no corta la tanda.
 */
export async function repararHilosSospechosos(limite = TOPE_SOSPECHOSOS): Promise<HiloReparado[]> {
  if ((await anchorPortListo()).mode === "disabled") return [];

  const vencido = new Date(Date.now() - RECLAMO_DEL_HILO_MS);
  const atrasados = await db
    .selectFrom("OnChainEvent")
    .select("stageId")
    .distinct()
    .where("eventType", "=", "STAGE_TRANSITION")
    .where("outputRef", "is", null)
    .where("stageId", "is not", null)
    .where((eb) =>
      eb.or([
        eb("status", "=", "Failed"),
        eb("updatedAt", "<", vencido),
        eb.exists(
          eb
            .selectFrom("OnChainEvent as siguiente")
            .select(sql.lit(1).as("one"))
            .whereRef("siguiente.stageId", "=", "OnChainEvent.stageId")
            .whereRef("siguiente.eventIndex", ">", "OnChainEvent.eventIndex")
        )
      ])
    )
    .limit(limite)
    .$narrowType<{ stageId: string }>()
    .execute();

  const reparados: HiloReparado[] = [];
  for (const { stageId } of atrasados) {
    try {
      reparados.push(...(await sincronizarHilo(stageId)).sincronizados);
    } catch (error) {
      console.error("[reconcile] la sincronización de un hilo falló", { stageId, error });
    }
  }
  return reparados;
}

export interface EtapaRetomada {
  stageId: string;
  txid: string | null;
}

/**
 * Arranca las etapas que siguen `Pending` con evidencia firmada: las que esperaban su plazo, o las que
 * tenían el hilo atrasado cuando se subió (SPEC-902 G0-3). El acto es de quien firmó la evidencia, y
 * queda a su nombre. Las que todavía no pueden, esperan; primero van las de plazo más viejo.
 */
export async function retomarEtapasEnEspera(limite = TOPE_SOSPECHOSOS): Promise<EtapaRetomada[]> {
  const enEspera = await db
    .selectFrom("Stage")
    .innerJoin("EvidenceSignature", "EvidenceSignature.stageId", "Stage.id")
    .leftJoin("StagePolicy", "StagePolicy.stageId", "Stage.id")
    .select(["Stage.id as stageId", "EvidenceSignature.userId as userId"])
    .where("Stage.state", "=", "Pending")
    .groupBy("Stage.id")
    .orderBy(sql`coalesce("StagePolicy"."deadline", 0)`)
    .limit(limite)
    .execute();

  const retomadas: EtapaRetomada[] = [];
  for (const { stageId, userId } of enEspera) {
    try {
      const paso = await transitionStage({
        stageId,
        to: "InProgress",
        actorUserId: userId,
        auditAction: "STAGE_WORK_INITIATED"
      });
      if (paso.ok) retomadas.push({ stageId, txid: paso.anchor.txid });
    } catch (error) {
      console.error("[reconcile] no se pudo retomar una etapa", { stageId, error });
    }
  }
  return retomadas;
}
