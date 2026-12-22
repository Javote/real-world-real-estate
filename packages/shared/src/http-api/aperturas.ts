import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { Cuid, ROLES } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// Quien puede leer algo puede dejar registrado que lo abrió: cada regla es la del GET de lo mismo.
const SU_UNIDAD: Guard = {
  roles: ["admin", "buyer"],
  acceso: { dueño: { via: "Unit", param: "id" } }
};
const miembroDe = (via: "Stage" | "Evidence"): Guard => ({
  roles: [...ROLES],
  acceso: { proyecto: { via, param: "id" }, membresias: ["developer", "buyer", "verifier"] }
});

/**
 * Lo que una persona abrió a propósito. La web lo manda recién cuando el contenido cargó.
 * `download` dice que se bajó el archivo, no que se vio en pantalla: por eso no es `document`.
 * Ninguno es de un agente (`nunca`): atestigua lo que hizo una persona.
 */
export class AperturasApi extends HttpApiGroup.make("aperturas")
  .add(
    HttpApiEndpoint.post("unidad", "/investor/units/:id/opens", {
      params: { id: Cuid },
      success: HttpApiSchema.NoContent
    })
      .annotate(ReglaDeAcceso, SU_UNIDAD)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("etapa", "/stages/:id/opens", {
      params: { id: Cuid },
      success: HttpApiSchema.NoContent
    })
      .annotate(ReglaDeAcceso, miembroDe("Stage"))
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("evidencia", "/evidence/:id/opens", {
      params: { id: Cuid },
      payload: Schema.Struct({ view: Schema.Literals(["document", "proof", "download"]) }),
      success: HttpApiSchema.NoContent
    })
      .annotate(ReglaDeAcceso, miembroDe("Evidence"))
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion)
  .annotate(HttpApi.PayloadParseOptions, { errors: "all", onExcessProperty: "error" }) {}
