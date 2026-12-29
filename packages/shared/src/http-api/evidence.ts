import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import {
  ActualizarEvidencia,
  ArchivosDelPaquete,
  Cuid,
  Evidencia,
  EvidenciaConDetalle,
  Hex64,
  OnChainEvent,
  PruebaDeEvidencia,
  Reconciliacion,
  ROLES
} from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

const MIEMBROS = ["developer", "buyer", "verifier"] as const;

const quienLaVe = (via: "Evidence" | "EvidenceBundle", param: string): Guard => ({
  roles: [...ROLES],
  acceso: { proyecto: { via, param }, membresias: [...MIEMBROS] }
});
const SU_DEVELOPER: Guard = {
  roles: ["admin", "developer"],
  acceso: { proyecto: { via: "Evidence", param: "id" }, membresias: ["developer"] }
};
const ADMIN_EN_EL_PROYECTO: Guard = {
  roles: ["admin"],
  acceso: { proyecto: { via: "Evidence", param: "id" }, membresias: [...MIEMBROS] }
};
const SOLO_ADMIN: Guard = { roles: ["admin"], acceso: "soloRol" };

/** El archivo tal cual se subió. El handler manda su tipo real: PDF, JPEG o PNG. */
const Archivo = Schema.Uint8Array.pipe(
  HttpApiSchema.asUint8Array({ contentType: "application/octet-stream" })
);

/** La evidencia ya subida: verla, bajarla, corregirla, anclarla y probarla. */
export class EvidenceApi extends HttpApiGroup.make("evidence")
  .add(
    HttpApiEndpoint.get("detalle", "/evidence/:id", {
      params: { id: Cuid },
      success: EvidenciaConDetalle
    })
      .annotate(ReglaDeAcceso, quienLaVe("Evidence", "id"))
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("descargar", "/evidence/:id/download", {
      params: { id: Cuid },
      success: Archivo
    })
      .annotate(ReglaDeAcceso, quienLaVe("Evidence", "id"))
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.patch("actualizar", "/evidence/:id", {
      params: { id: Cuid },
      payload: ActualizarEvidencia,
      success: Evidencia,
      error: errorDeclarado("EVIDENCE_SIGNED", "Signed evidence cannot move to another stage")
    })
      .annotate(ReglaDeAcceso, SU_DEVELOPER)
      // Fija `issuingAuthority`: "declara provenir de esta autoridad externa" (D-026).
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("reconciliar", "/evidence/reconcile", { success: Reconciliacion })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("anclar", "/evidence/:id/anchor", {
      params: { id: Cuid },
      success: [OnChainEvent.pipe(HttpApiSchema.status(201)), OnChainEvent]
    })
      .annotate(ReglaDeAcceso, ADMIN_EN_EL_PROYECTO)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.delete("borrar", "/evidence/:id", {
      params: { id: Cuid },
      success: HttpApiSchema.NoContent,
      error: errorDeclarado("EVIDENCE_ANCHORED", "Evidence is anchored and cannot be deleted")
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("prueba", "/evidence/:bundleId/proof/:fileHash", {
      params: { bundleId: Cuid, fileHash: Hex64 },
      success: PruebaDeEvidencia
    })
      .annotate(ReglaDeAcceso, quienLaVe("EvidenceBundle", "bundleId"))
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("archivos", "/evidence/:bundleId/files", {
      params: { bundleId: Cuid },
      success: ArchivosDelPaquete
    })
      .annotate(ReglaDeAcceso, quienLaVe("EvidenceBundle", "bundleId"))
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .middleware(Autorizacion) {}
