import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import {
  Cuid,
  Dossier,
  NotaryKpis,
  PaginaDeFirmas,
  PendingDossier,
  PorCursor,
  queryConSuTipo
} from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// El escribano no tiene membresía por proyecto: la cola es compartida (SPEC-615, decisión 1).
const NOTARY_SOLO_ROL: Guard = { roles: ["admin", "notary"], acceso: "soloRol" };
const NOTARY_LO_SUYO: Guard = {
  roles: ["admin", "notary"],
  acceso: { scopeEnQuery: "Dossier.signedById = usuario" }
};
const DUEÑO_DE_LA_UNIDAD: Guard = {
  roles: ["admin", "buyer"],
  acceso: { dueño: { via: "Unit", param: "id" } }
};

export const DossierNoEncontrado = errorDeclarado("NOT_FOUND", "Dossier not found");

/** Las lecturas del dossier (E3 y E4): las mutaciones siguen en oRPC hasta que el HttpApi reciba cuerpos. */
export class DossierApi extends HttpApiGroup.make("dossier")
  .add(
    HttpApiEndpoint.get("kpis", "/notary/kpis", { success: NotaryKpis })
      .annotate(ReglaDeAcceso, NOTARY_LO_SUYO)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("pendientes", "/notary/dossiers/pending", {
      success: Schema.Array(PendingDossier)
    })
      .annotate(ReglaDeAcceso, NOTARY_SOLO_ROL)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("porId", "/notary/dossiers/:id", {
      params: { id: Cuid },
      success: Dossier,
      error: DossierNoEncontrado
    })
      .annotate(ReglaDeAcceso, NOTARY_SOLO_ROL)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("firmas", "/notary/signatures", {
      query: PorCursor,
      success: PaginaDeFirmas
    })
      .annotate(OpenApi.Transform, queryConSuTipo(PorCursor))
      .annotate(ReglaDeAcceso, NOTARY_LO_SUYO)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("deLaUnidad", "/investor/units/:id/dossier", {
      params: { id: Cuid },
      success: Dossier,
      error: DossierNoEncontrado
    })
      .annotate(ReglaDeAcceso, DUEÑO_DE_LA_UNIDAD)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .middleware(Autorizacion) {}
