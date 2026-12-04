import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import { Cuid, Dossier } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// El escribano no tiene membresía por proyecto: la cola es compartida (SPEC-615, decisión 1).
const NOTARY_SOLO_ROL: Guard = { roles: ["admin", "notary"], acceso: "soloRol" };

export const DossierNoEncontrado = errorDeclarado("NOT_FOUND", "Dossier not found");

export class DossierApi extends HttpApiGroup.make("dossier")
  .add(
    HttpApiEndpoint.get("porId", "/notary/dossiers/:id", {
      params: { id: Cuid },
      success: Dossier,
      error: DossierNoEncontrado
    })
      .annotate(ReglaDeAcceso, NOTARY_SOLO_ROL)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .middleware(Autorizacion) {}
