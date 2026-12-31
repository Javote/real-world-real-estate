import type { Esquemas } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import { consulta, type Db } from "../../platform/servicios/db.js";
import { conteosDeDisputas } from "../disputas/casos.js";
import { tasaDeDisputas } from "../disputas/rules.js";
import { puntajes } from "../encuestas/queries.js";
import { resumen as resumenNps } from "../encuestas/rules.js";
import * as q from "./queries.js";
import { promedio, suma, sumaPorMoneda, tasa } from "./rules.js";

type Proyectos = readonly string[] | undefined;
type Completitud = typeof Esquemas.CompletitudDocumental.Type;
type Critico = Awaited<ReturnType<typeof q.criticosPorUnidadVendida>>[number];

/** SPEC-504: el estado de hoy, no una foto histórica. Una unidad sin comprador no entra. */
const completitudDe = (unidades: readonly Critico[]): Completitud => {
  const perUnit = unidades.map(({ unitId, completedRequired, totalRequired }) => ({
    unitId,
    completedRequired,
    totalRequired,
    rate: tasa(completedRequired, totalRequired)
  }));
  return { perUnit, overallRate: promedio(perUnit.map((u) => u.rate)) };
};

export const completitud = (projectIds: Proyectos): Effect.Effect<Completitud, never, Db> =>
  consulta((k) => q.criticosPorUnidadVendida(k, projectIds)).pipe(Effect.map(completitudDe));

/**
 * SPEC-501: cada número se calcula al leer, sin tabla ni caché, y la base se lee una sola vez para
 * todos los proyectos. El total sale de las filas, no de los proyectos: una tasa no se suma.
 */
export const piloto = Effect.fnUntraced(function* (
  projectIds: Proyectos
): Effect.fn.Return<typeof Esquemas.InformeDelPiloto.Type, never, Db> {
  const [proyectos, contratos, bundles, criticos, conteos, encuestas] = yield* Effect.all(
    [
      consulta((k) => q.proyectos(k, projectIds)),
      consulta((k) => q.contratos(k, projectIds)),
      consulta((k) => q.bundles(k, projectIds)),
      consulta((k) => q.criticosPorUnidadVendida(k, projectIds)),
      conteosDeDisputas(projectIds),
      consulta((k) => puntajes(k, projectIds))
    ],
    { concurrency: "unbounded" }
  );

  const metricas = (
    entra: (fila: { projectId: string }) => boolean
  ): typeof Esquemas.MetricasDelPiloto.Type => {
    const firmados = contratos.filter(entra);
    const disputas = tasaDeDisputas(conteos.filter(entra));
    return {
      signedContractsCount: suma(firmados.map((c) => c.firmados)),
      evidenceBundlesCount: suma(bundles.filter(entra).map((b) => b.cantidad)),
      releasesCount: disputas.releases,
      uniqueWalletsCount: null,
      declaredValueByCurrency: sumaPorMoneda(firmados),
      documentCompletenessRate: completitudDe(criticos.filter(entra)).overallRate,
      disputesCount: disputas.disputes,
      disputeRate: disputas.rate,
      nps: resumenNps(encuestas.filter(entra))
    };
  };

  return {
    total: metricas(() => true),
    perProject: proyectos.map((p) => ({
      projectId: p.id,
      projectName: p.name,
      ...metricas((fila) => fila.projectId === p.id)
    }))
  };
});
