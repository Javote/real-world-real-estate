import type { Esquemas } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import { reconciliarAnclajes } from "../../domain/reconcile.js";
import { consulta, type Db } from "../../platform/servicios/db.js";
import * as q from "./queries.js";
import * as reglas from "./rules.js";

export const registro = (): Effect.Effect<(typeof Esquemas.FilaDelAudit.Type)[], never, Db> =>
  consulta(q.ultimas);

/** Barre los anclajes pendientes antes de medir: uno recién confirmado también es una muestra. */
export const deLaReservaAlEscrow = Effect.fnUntraced(function* (): Effect.fn.Return<
  typeof Esquemas.DeLaReservaAlEscrow.Type,
  never,
  Db
> {
  yield* Effect.promise(() => reconciliarAnclajes());
  const eventos = yield* consulta(q.aceptacionesConfirmadas);
  const medida = reglas.deLaReservaAlEscrow(eventos);
  const descartadas = eventos.length - medida.sampleSize;
  if (descartadas > 0) {
    yield* Effect.sync(() => {
      console.warn("[telemetry] reservation-to-escrow: duraciones negativas descartadas", {
        descartadas
      });
    });
  }
  return medida;
});
