import type { DisputeOutcome, DisputeStatus } from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { createId } from "../../db/id.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES, type ErrorDeApi } from "../../platform/servicios/errores.js";
import * as q from "./queries.js";
import type { ConteoDeDisputas } from "./rules.js";

type Disputa = typeof Esquemas.Disputa.Type;
type Proyectos = readonly string[] | undefined;

function aDisputa(fila: q.FilaDeDisputa): Disputa {
  return { ...fila, resolvedAt: fila.resolvedAt === null ? null : new Date(fila.resolvedAt) };
}

// `reason` y `resolution` no van al audit: son texto libre, y el audit dice quién hizo qué (regla 2).
export const abrir = Effect.fnUntraced(function* (input: {
  stageId: string;
  reason: string;
  actorId: string;
}): Effect.fn.Return<Disputa, never, Db | Audit> {
  const db = yield* Db;
  const audit = yield* Audit;
  const { projectId } = yield* db.consulta((k) => q.proyectoDelStage(k, input.stageId));
  const id = createId();
  const [[fila]] = yield* db.enLote(
    q.insertar(db.kysely, {
      id,
      stageId: input.stageId,
      projectId,
      openedById: input.actorId,
      reason: input.reason,
      createdAt: yield* DateTime.nowAsDate
    }),
    audit.fila({
      actorUserId: input.actorId,
      action: "OPEN_DISPUTE",
      entityType: "Dispute",
      entityId: id,
      metadata: { stageId: input.stageId }
    })
  );
  return aDisputa(fila!);
});

export const listar = (filtro: { projectId: string; status: DisputeStatus | undefined }) =>
  consulta((k) => q.delProyecto(k, filtro.projectId, filtro.status)).pipe(
    Effect.map((filas) => filas.map(aDisputa))
  );

export const resolver = Effect.fnUntraced(function* (input: {
  id: string;
  outcome: DisputeOutcome;
  resolution: string;
  actorId: string;
}): Effect.fn.Return<
  Disputa,
  ErrorDeApi<"NOT_FOUND" | "DISPUTE_ALREADY_RESOLVED" | "REFUND_WITHOUT_RELEASE">,
  Db | Audit
> {
  const db = yield* Db;
  const audit = yield* Audit;
  const disputa = yield* db.consulta((k) => q.disputaPorId(k, input.id));
  if (!disputa) return yield* new ERRORES.NOT_FOUND();
  if (disputa.status === "Resolved") return yield* new ERRORES.DISPUTE_ALREADY_RESOLVED();
  // No se declara el reembolso de algo que nunca se liberó.
  if (
    input.outcome === "RefundAgreed" &&
    !(yield* db.consulta((k) => q.huboLiberacion(k, disputa.stageId)))
  ) {
    return yield* new ERRORES.REFUND_WITHOUT_RELEASE();
  }

  // Un lote: el reclamo y su audit, que entra solo si el reclamo ganó.
  const [[reclamada]] = yield* db.enLote(
    q.reclamarResolucion(db.kysely, {
      id: disputa.id,
      outcome: input.outcome,
      resolution: input.resolution,
      resolvedById: input.actorId,
      resolvedAt: yield* DateTime.nowAsDate
    }),
    audit.siGano({
      actorUserId: input.actorId,
      action: "RESOLVE_DISPUTE",
      entityType: "Dispute",
      entityId: disputa.id,
      metadata: { outcome: input.outcome }
    })
  );
  // Otra resolución ganó entre la lectura y el reclamo.
  if (!reclamada) return yield* new ERRORES.DISPUTE_ALREADY_RESOLVED();
  return aDisputa(reclamada);
});

/** Cuántas disputas y cuántas liberaciones tiene cada proyecto: una fila por cuenta. */
export const conteosDeDisputas = (
  projectIds: Proyectos
): Effect.Effect<ConteoDeDisputas[], never, Db> =>
  Db.use((db) =>
    Effect.all(
      [
        db.consulta((k) => q.disputasPorProyecto(k, projectIds)),
        db.consulta((k) => q.liberacionesPorProyecto(k, projectIds))
      ],
      { concurrency: "unbounded" }
    )
  ).pipe(
    Effect.map(([disputas, liberaciones]) => [
      ...disputas.map((f) => ({ projectId: f.projectId, disputes: f.cantidad, releases: 0 })),
      ...liberaciones.map((f) => ({ projectId: f.projectId, disputes: 0, releases: f.cantidad }))
    ])
  );
