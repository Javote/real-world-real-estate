import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { CompletitudDocumental, Cuid, InformeDelPiloto, ListaDeIds } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// Números de negocio agregados de todos los proyectos: solo el admin (SPEC-501).
const SOLO_ADMIN: Guard = { roles: ["admin"], acceso: "soloRol" };

/** Las métricas del piloto (SPEC-501, SPEC-504): se calculan al leer, nunca se guardan. */
export class MetricasApi extends HttpApiGroup.make("metricas")
  .add(
    HttpApiEndpoint.get("completitud", "/admin/document-completeness", {
      query: { projectId: Schema.optionalKey(Cuid) },
      success: CompletitudDocumental
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("piloto", "/admin/pilot-metrics", {
      query: { projectIds: Schema.optionalKey(ListaDeIds) },
      success: InformeDelPiloto
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion)
  // Los queries eran `strictObject`: una clave de más es 400, no un filtro que se ignora.
  .annotate(HttpApi.QueryParseOptions, { errors: "all", onExcessProperty: "error" }) {}
