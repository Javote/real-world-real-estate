import type { DocumentCompleteness, PilotMetrics, PilotMetricsReport } from "@plataforma/shared";
import { Effect } from "effect";
import type { Database } from "../../db/types.js";
import type { Kysely } from "../../lib/kysely.js";
import { Db } from "../../platform/servicios/db.js";
import { tasaDeDisputas } from "../disputas/casos.js";
import { resumen as resumenNps } from "../encuestas/casos.js";
import * as q from "./queries.js";
import { promedio, tasa } from "./rules.js";

type Proyectos = readonly string[] | undefined;

const consulta = <A>(f: (kysely: Kysely<Database>) => Promise<A>) => Db.use((db) => db.consulta(f));

/** SPEC-504: el estado de hoy, no una foto histórica. Una unidad sin comprador no entra. */
export const completitud = (
  projectIds: Proyectos
): Effect.Effect<DocumentCompleteness, never, Db> =>
  consulta((k) => q.criticosPorUnidadVendida(k, projectIds)).pipe(
    Effect.map((unidades) => {
      const perUnit = unidades.map((u) => ({
        ...u,
        rate: tasa(u.completedRequired, u.totalRequired)
      }));
      return { perUnit, overallRate: promedio(perUnit.map((u) => u.rate)) };
    })
  );

const metricasDe = (projectIds: Proyectos): Effect.Effect<PilotMetrics, never, Db> =>
  Effect.all(
    [
      consulta((k) => q.contratosFirmados(k, projectIds)),
      consulta((k) => q.bundles(k, projectIds)),
      consulta((k) => q.valorDeclarado(k, projectIds)),
      completitud(projectIds),
      tasaDeDisputas(projectIds),
      resumenNps(projectIds)
    ],
    { concurrency: "unbounded" }
  ).pipe(
    Effect.map(([firmados, bundles, valor, documentacion, disputas, nps]) => ({
      signedContractsCount: firmados,
      evidenceBundlesCount: bundles,
      releasesCount: disputas.releases,
      uniqueWalletsCount: null,
      declaredValueByCurrency: valor,
      documentCompletenessRate: documentacion.overallRate,
      disputesCount: disputas.disputes,
      disputeRate: disputas.rate,
      nps
    }))
  );

/**
 * SPEC-501: cada número se calcula al leer, sin tabla ni caché. El total se calcula aparte, no sumando
 * los proyectos: una tasa no se suma.
 */
export const piloto = Effect.fnUntraced(function* (
  projectIds: Proyectos
): Effect.fn.Return<PilotMetricsReport, never, Db> {
  const elegidos = yield* consulta((k) => q.proyectos(k, projectIds));
  const [total, porProyecto] = yield* Effect.all(
    [
      metricasDe(projectIds),
      Effect.forEach(elegidos, (p) => metricasDe([p.id]), { concurrency: "unbounded" })
    ],
    { concurrency: "unbounded" }
  );
  return {
    total,
    perProject: elegidos.map((p, i) => ({
      projectId: p.id,
      projectName: p.name,
      ...porProyecto[i]!
    }))
  };
});
