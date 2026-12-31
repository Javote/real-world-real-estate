import type { StageState } from "@plataforma/shared";
import { type Esquemas, NoEncontradoPorElGuard } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import type { UserRole } from "../../db/types.js";
import { cabezaDelHilo, transitionStage } from "../../domain/stage-transition.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import * as q from "./queries.js";
import { tocaLaIdentidad } from "./rules.js";

export const detalle = (id: string) =>
  Effect.all([consulta((k) => q.detalle(k, id)), Effect.promise(() => cabezaDelHilo(id))], {
    concurrency: "unbounded"
  }).pipe(Effect.map(([etapa, hilo]) => ({ ...etapa, hasOnChainThread: hilo !== null })));

export const actualizar = Effect.fnUntraced(function* (input: {
  id: string;
  cambio: typeof Esquemas.ActualizarEtapa.Type;
  actorId: string;
}) {
  const db = yield* Db;
  const audit = yield* Audit;
  const cambio = { ...input.cambio, updatedAt: yield* DateTime.nowAsDate };
  const [[etapa]] = yield* db.enLote(
    tocaLaIdentidad(input.cambio)
      ? q.actualizarSinHilo(db.kysely, input.id, cambio)
      : q.actualizar(db.kysely, input.id, cambio),
    audit.siGano({
      actorUserId: input.actorId,
      action: "UPDATE_STAGE",
      entityType: "Stage",
      entityId: input.id
    })
  );
  if (!etapa) return yield* new ERRORES.STAGE_IDENTITY_IMMUTABLE();
  return etapa;
});

/** Mueve la etapa y ancla el evento. Lo que la FSM no deja sale con su código. */
export const mover = Effect.fnUntraced(function* (input: Parameters<typeof transitionStage>[0]) {
  const resultado = yield* Effect.promise(() => transitionStage(input));
  if (resultado.ok) return { ...resultado.stage, anchor: resultado.anchor };
  if (resultado.code === "STAGE_NOT_FOUND") {
    return yield* new NoEncontradoPorElGuard.Clase({ message: "Stage not found" });
  }
  if (resultado.code === "STAGE_TRANSITION_INVALID") {
    return yield* new ERRORES.STAGE_TRANSITION_INVALID({
      message: `Invalid stage transition: ${resultado.from} → ${resultado.to}`
    });
  }
  return yield* new ERRORES[resultado.code]();
});

/** El developer solo reanuda o arranca: certificar y observar son del certifier (M2-D1 §4). */
export const transicionar = Effect.fnUntraced(function* (input: {
  id: string;
  a: StageState;
  actorId: string;
  rol: UserRole;
}) {
  if (input.rol !== "admin" && input.a !== "InProgress") {
    return yield* new ERRORES.STAGE_TRANSITION_FORBIDDEN();
  }
  return yield* mover({ stageId: input.id, to: input.a, actorUserId: input.actorId });
});
