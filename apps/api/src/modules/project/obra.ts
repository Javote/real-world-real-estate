import { NoEncontradoPorElGuard } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import { politicaVisible } from "../../domain/politica-visible.js";
import { reconciliarAlLeer } from "../../domain/reconcile.js";
import { retryStageMint } from "../../domain/stage-transition.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import * as q from "./queries.js";

type EtapaDe = { projectId: string; stageId: string };

const noEncontrada = (message: string) => new NoEncontradoPorElGuard.Clase({ message });

export const etapas = (projectId: string) =>
  consulta((k) => q.etapas(k, projectId)).pipe(
    Effect.map(({ filas, conHilo }) => {
      const hilos = new Set(conHilo.map((e) => e.stageId));
      return filas.map((etapa) => ({ ...etapa, hasOnChainThread: hilos.has(etapa.id) }));
    })
  );

export const etapa = Effect.fnUntraced(function* (donde: EtapaDe) {
  const [suya] = yield* Effect.all(
    [consulta((k) => q.etapaConPolitica(k, donde)), reconciliarAlLeer(donde)],
    { concurrency: "unbounded" }
  );
  if (!suya) return yield* noEncontrada("Stage not found");
  const { evidences, bundle, events } = yield* consulta((k) => q.obraDeLaEtapa(k, suya.id));
  const { signers, deadline, ...fila } = suya;
  return {
    ...fila,
    policy: politicaVisible({ signers, deadline }),
    evidences,
    bundle: bundle ?? null,
    hasOnChainThread: events.some((e) => e.outputRef !== null),
    events
  };
});

export const reintentarAnclaje = Effect.fnUntraced(function* (
  input: EtapaDe & { actorId: string }
) {
  if (!(yield* consulta((k) => q.etapaConPolitica(k, input)))) {
    return yield* noEncontrada("Stage does not belong to project");
  }
  const resultado = yield* Effect.promise(() => retryStageMint(input.stageId));
  if (!resultado.ok) {
    if (resultado.code === "STAGE_NOT_FOUND") return yield* noEncontrada("Stage not found");
    return yield* new ERRORES[resultado.code]();
  }
  yield* (yield* Audit).registrar({
    actorUserId: input.actorId,
    action: "RETRY_STAGE_ANCHOR",
    entityType: "Stage",
    entityId: resultado.stage.id
  });
  return { ...resultado.stage, anchor: resultado.anchor };
});
