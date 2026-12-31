import { Schema, SchemaTransformation } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { ERROR_CODES } from "../errors";
import { EVIDENCE_MAX_FILE_BYTES, EVIDENCE_MAX_FILES } from "../evidence-rules";
import { errorDeclarado } from "./errores";
import {
  ActualizarEvidencia,
  ArchivoRechazado,
  ArchivosDelPaquete,
  Cuid,
  Evidencia,
  EvidenciaConDetalle,
  EvidenciaSubida,
  Hex64,
  OnChainEvent,
  PruebaDeEvidencia,
  Reconciliacion,
  ROLES,
  SubirEvidencia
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

const SUBE_EL_DEVELOPER: Guard = {
  roles: ["admin", "developer"],
  acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
};

/** Un lote sin un solo archivo que entre: el único error que dice qué pasó con cada uno. */
export class NingunArchivoAceptado extends Schema.TaggedError<NingunArchivoAceptado>()(
  "NingunArchivoAceptado",
  { rejected: Schema.Array(ArchivoRechazado) }
) {}

const { status: STATUS_SIN_ARCHIVOS } = ERROR_CODES.NO_FILES_ACCEPTED;
const CableSinArchivos = Schema.Struct({
  defined: Schema.Literal(true),
  code: Schema.Literal("NO_FILES_ACCEPTED"),
  status: Schema.Literal(STATUS_SIN_ARCHIVOS),
  message: Schema.String,
  rejected: Schema.Array(ArchivoRechazado)
});
export const SinArchivosEnElCable = CableSinArchivos.pipe(
  Schema.decodeTo(
    NingunArchivoAceptado,
    SchemaTransformation.transform<
      typeof NingunArchivoAceptado.Encoded,
      typeof CableSinArchivos.Type
    >({
      decode: ({ rejected }) => ({ _tag: "NingunArchivoAceptado", rejected }),
      encode: ({ rejected }) => ({
        defined: true,
        code: "NO_FILES_ACCEPTED",
        status: STATUS_SIN_ARCHIVOS,
        message: "No file was accepted",
        rejected
      })
    })
  )
).annotate({ httpApiStatus: STATUS_SIN_ARCHIVOS });

/**
 * El payload llega como stream y no ya guardado: el handler mira la etapa antes de recibir un byte. El
 * parser cuenta los headers de cada parte, por eso el margen; el tope exacto lo pone `recibirArchivos`.
 */
const LoteDeEvidencia = SubirEvidencia.pipe(
  HttpApiSchema.asMultipartStream({
    maxParts: EVIDENCE_MAX_FILES + 20,
    maxFieldSize: 1024 * 1024,
    maxFileSize: EVIDENCE_MAX_FILE_BYTES + 64 * 1024,
    maxTotalSize: EVIDENCE_MAX_FILES * EVIDENCE_MAX_FILE_BYTES + 1024 * 1024
  })
);

/** La evidencia de una etapa: subirla, verla, bajarla, corregirla, anclarla y probarla. */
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
  .add(
    HttpApiEndpoint.post("subir", "/developer/projects/:id/stages/:stageId/evidence", {
      params: { id: Cuid, stageId: Cuid },
      payload: LoteDeEvidencia,
      success: EvidenciaSubida.pipe(HttpApiSchema.status(201)),
      error: [
        errorDeclarado("LIMIT_FILE_SIZE", "File too large"),
        errorDeclarado(
          "EVIDENCE_UNATTRIBUTED",
          "Authoritative evidence must name its issuing authority"
        ),
        errorDeclarado(
          "EVIDENCE_UNSIGNED",
          "Evidence must be signed by its uploader with a registered passkey"
        ),
        SinArchivosEnElCable,
        errorDeclarado(
          "STAGE_ALREADY_COMPLETED",
          "A completed stage does not accept more evidence"
        ),
        errorDeclarado(
          "EVIDENCE_ALREADY_IN_STAGE",
          "One of the files in this batch was already uploaded to this stage"
        ),
        errorDeclarado("RESOURCE_ALREADY_EXISTS", "Resource already exists")
      ]
    })
      .annotate(ReglaDeAcceso, SUBE_EL_DEVELOPER)
      // La firma una persona, con su passkey (D-112).
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion) {}
