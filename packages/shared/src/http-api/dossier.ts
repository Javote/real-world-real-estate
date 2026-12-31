import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import {
  Cuid,
  Dossier,
  DossierCompartido,
  DossierPublico,
  FirmaDelDossier,
  FirmarDossier,
  NotaryKpis,
  PaginaDeFirmas,
  PendingDossier,
  PorCursor,
  queryConSuTipo,
  RechazarDossier,
  RechazoDelDossier,
  RevisarSeccion,
  SeccionesDelDossier,
  TokenDelLink
} from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, Publico, ReglaDeAcceso } from "./seguridad";

// El escribano no tiene membresía por proyecto: la cola es compartida (SPEC-615, decisión 1).
const NOTARY_SOLO_ROL: Guard = { roles: ["admin", "notary"], acceso: "soloRol" };
// Ni el admin: la constancia es de quien revisó.
const SOLO_EL_NOTARIO: Guard = { roles: ["notary"], acceso: "soloRol" };
const NOTARY_LO_SUYO: Guard = {
  roles: ["admin", "notary"],
  acceso: { scopeEnQuery: "Dossier.signedById = usuario" }
};
const DUEÑO_DE_LA_UNIDAD: Guard = {
  roles: ["admin", "buyer"],
  acceso: { dueño: { via: "Unit", param: "id" } }
};

export const DossierNoEncontrado = errorDeclarado("NOT_FOUND", "Dossier not found");
// Lo que el notary revisó ya no es lo que el dossier compromete: tiene que volver a mirarlo (H9).
const DossierCambio = errorDeclarado(
  "DOSSIER_CHANGED",
  "The dossier changed since it was reviewed"
);

/**
 * Firmar es 201 la primera vez y 200 si repite la firma con el hash firmado: el 201 es el éxito que
 * se codifica solo; el 200 lo arma el handler.
 */
export const FirmaNueva = FirmaDelDossier.pipe(HttpApiSchema.status(201));

/** El PDF del dossier: binario, no JSON; el nombre del archivo va en `content-disposition`. */
export const PdfDelDossier = Schema.Uint8Array.pipe(
  HttpApiSchema.asUint8Array({ contentType: "application/pdf" })
);

/**
 * El dossier en el HttpApi (E3 y E4). El link público va después de `.middleware(Autorizacion)`,
 * que alcanza solo a lo agregado antes, con `Publico` y su limitador por path en `app.ts`.
 */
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
  .add(
    HttpApiEndpoint.post("firmar", "/notary/dossiers/:id/sign", {
      params: { id: Cuid },
      payload: FirmarDossier,
      success: [FirmaNueva, FirmaDelDossier],
      error: [
        DossierNoEncontrado,
        DossierCambio,
        errorDeclarado("DOSSIER_NOT_SIGNABLE", "Dossier is not awaiting signature")
      ]
    })
      .annotate(ReglaDeAcceso, NOTARY_SOLO_ROL)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("rechazar", "/notary/dossiers/:id/reject", {
      params: { id: Cuid },
      payload: RechazarDossier,
      success: RechazoDelDossier,
      error: [
        DossierNoEncontrado,
        DossierCambio,
        errorDeclarado("DOSSIER_SIGNED", "Dossier already signed"),
        errorDeclarado("DOSSIER_NOT_REJECTABLE", "Dossier is not awaiting review")
      ]
    })
      .annotate(ReglaDeAcceso, NOTARY_SOLO_ROL)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  // `nunca`: trae el nombre de quien revisó y el monto del contrato, y ningún agente es un notario.
  .add(
    HttpApiEndpoint.get("secciones", "/notary/dossiers/:id/sections", {
      params: { id: Cuid },
      success: SeccionesDelDossier,
      error: DossierNoEncontrado
    })
      .annotate(ReglaDeAcceso, NOTARY_SOLO_ROL)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("revisarSeccion", "/notary/dossiers/:id/sections", {
      params: { id: Cuid },
      payload: RevisarSeccion,
      success: SeccionesDelDossier,
      error: [
        DossierNoEncontrado,
        DossierCambio,
        errorDeclarado("DOSSIER_NOT_REVIEWABLE", "Dossier is not awaiting review")
      ]
    })
      .annotate(ReglaDeAcceso, SOLO_EL_NOTARIO)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("compartir", "/investor/units/:id/dossier/share", {
      params: { id: Cuid },
      success: DossierCompartido.pipe(HttpApiSchema.status(201)),
      error: DossierNoEncontrado
    })
      .annotate(ReglaDeAcceso, DUEÑO_DE_LA_UNIDAD)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("exportar", "/investor/units/:id/dossier/export.pdf", {
      params: { id: Cuid },
      success: PdfDelDossier,
      error: DossierNoEncontrado
    })
      .annotate(ReglaDeAcceso, DUEÑO_DE_LA_UNIDAD)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .middleware(Autorizacion)
  .add(
    HttpApiEndpoint.get("publico", "/public/dossier/:shareToken", {
      params: { shareToken: TokenDelLink },
      success: DossierPublico,
      error: DossierNoEncontrado
    })
      .middleware(Publico)
      .annotate(ReglaDeAcceso, { sinSesion: true })
      .annotate(ClaseDeLaRuta, "nunca")
  ) {}
