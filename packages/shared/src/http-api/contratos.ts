import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard, ReglaSimple } from "../contract/guard";
import { EVIDENCE_MAX_FILE_BYTES } from "../evidence-rules";
import { errorDeclarado } from "./errores";
import {
  ConfirmarDocumentoDelContrato,
  Cuid,
  DocumentoDelContrato,
  SubirDocumentoDelContrato
} from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// M2-D1 §4: el developer lo escribe; el comprador de ese contrato y el notario lo leen; el
// certificador no.
const SU_DEVELOPER: ReglaSimple = {
  proyecto: { via: "Contract", param: "id" },
  membresias: ["developer"]
};
const LO_SUBE: Guard = { roles: ["admin", "developer"], acceso: SU_DEVELOPER };
const SUS_PARTES: Guard = {
  roles: ["admin", "developer", "buyer"],
  acceso: { alguna: [SU_DEVELOPER, { dueño: { via: "Contract", param: "id" } }] }
};
// Ni el admin: confirmar es un acto del comprador.
const SU_COMPRADOR: Guard = {
  roles: ["buyer"],
  acceso: { dueño: { via: "Contract", param: "id" } }
};
const EL_NOTARIO: Guard = { roles: ["admin", "notary"], acceso: "soloRol" };

/** Lo más grande que se recibe por un contrato, con aire para los headers de la parte. */
export const TOPE_DEL_CONTRATO = EVIDENCE_MAX_FILE_BYTES + 1024 * 1024;

// El tope exacto lo pone `recibirArchivos`: el parser cuenta los headers de cada parte.
const Contrato = SubirDocumentoDelContrato.pipe(
  HttpApiSchema.asMultipartStream({
    maxParts: 20,
    maxFieldSize: 64 * 1024,
    maxFileSize: EVIDENCE_MAX_FILE_BYTES + 64 * 1024,
    maxTotalSize: TOPE_DEL_CONTRATO
  })
);

const Pdf = Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array({ contentType: "application/pdf" }));

const SIN_DOCUMENTO = errorDeclarado("NOT_FOUND", "Contract document not found");

/**
 * El PDF del contrato que las dos partes firmaron fuera de la plataforma (SPEC-902 G3-3b). Nada de esto
 * lo hace un agente: el archivo trae los datos de las partes.
 */
export class ContratosApi extends HttpApiGroup.make("contratos")
  .add(
    HttpApiEndpoint.put("subirDocumento", "/developer/contracts/:id/document", {
      params: { id: Cuid },
      payload: Contrato,
      success: DocumentoDelContrato,
      error: [
        errorDeclarado("LIMIT_FILE_SIZE", "File too large"),
        errorDeclarado("UNSUPPORTED_FILE_TYPE", "The contract must be a PDF"),
        errorDeclarado(
          "CONTRACT_DOCUMENT_CONFIRMED",
          "The buyer already confirmed this contract, so its file cannot change"
        )
      ]
    })
      .annotate(ReglaDeAcceso, LO_SUBE)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("documento", "/contracts/:id/document", {
      params: { id: Cuid },
      success: Pdf,
      error: SIN_DOCUMENTO
    })
      .annotate(ReglaDeAcceso, SUS_PARTES)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("documentoParaElNotario", "/notary/contracts/:id/document", {
      params: { id: Cuid },
      success: Pdf,
      error: SIN_DOCUMENTO
    })
      .annotate(ReglaDeAcceso, EL_NOTARIO)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("confirmarDocumento", "/investor/contracts/:id/document/confirm", {
      params: { id: Cuid },
      payload: ConfirmarDocumentoDelContrato,
      success: DocumentoDelContrato,
      error: [
        SIN_DOCUMENTO,
        errorDeclarado(
          "CONTRACT_DOCUMENT_CHANGED",
          "The contract file changed since the buyer opened it"
        )
      ]
    })
      .annotate(ReglaDeAcceso, SU_COMPRADOR)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion) {}
