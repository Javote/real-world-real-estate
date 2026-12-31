import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import { AbrirDisputa, Cuid, Disputa, FiltroDeDisputas, ResolverDisputa } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// Abrir y resolver son roles distintos a propósito (SPEC-502): quien reclama no cierra su reclamo.
const PARTE_DEL_STAGE: Guard = {
  roles: ["developer", "buyer"],
  acceso: {
    proyecto: { via: "Stage", param: "stageId", en: "body" },
    membresias: ["developer", "buyer"]
  }
};
// El comprador no lista: el `reason` de otro comprador del proyecto no es suyo para leer.
const DEL_PROYECTO: Guard = {
  roles: ["admin", "developer", "verifier"],
  acceso: {
    proyecto: { param: "projectId", en: "query" },
    membresias: ["developer", "verifier"]
  }
};
const CERTIFICADOR_DEL_PROYECTO: Guard = {
  roles: ["admin", "verifier"],
  acceso: { proyecto: { via: "Dispute", param: "id" }, membresias: ["verifier"] }
};

const ESTRICTO = { errors: "all", onExcessProperty: "error" } as const;

/** El desacuerdo entre las partes de una etapa (SPEC-502): nunca se ancla ni mueve valor. */
export class DisputasApi extends HttpApiGroup.make("disputas")
  .add(
    HttpApiEndpoint.post("abrir", "/disputes", {
      payload: AbrirDisputa,
      success: Disputa.pipe(HttpApiSchema.status(201))
    })
      .annotate(ReglaDeAcceso, PARTE_DEL_STAGE)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("listar", "/disputes", {
      query: FiltroDeDisputas,
      success: Schema.Array(Disputa)
    })
      .annotate(ReglaDeAcceso, DEL_PROYECTO)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.post("resolver", "/disputes/:id/resolve", {
      params: { id: Cuid },
      payload: ResolverDisputa,
      success: Disputa,
      error: [
        errorDeclarado("NOT_FOUND", "Dispute not found"),
        errorDeclarado("DISPUTE_ALREADY_RESOLVED", "Dispute is already resolved"),
        errorDeclarado(
          "REFUND_WITHOUT_RELEASE",
          "No payment was released for this stage, so no refund can be agreed"
        )
      ]
    })
      .annotate(ReglaDeAcceso, CERTIFICADOR_DEL_PROYECTO)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion)
  .annotate(HttpApi.PayloadParseOptions, ESTRICTO)
  .annotate(HttpApi.QueryParseOptions, ESTRICTO) {}
