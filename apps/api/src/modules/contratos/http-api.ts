import { Api, CurrentUser, TOPE_DEL_CONTRATO } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { drenarElCuerpo } from "../../platform/recibir-archivos.js";
import * as casos from "./casos.js";

const descarga = (contractId: string) =>
  Effect.map(casos.documento(contractId), (contenido) =>
    HttpServerResponse.raw(contenido, {
      contentType: "application/pdf",
      headers: { "content-disposition": `attachment; filename="contract-${contractId}.pdf"` }
    })
  );

export const ContratosLive = HttpApiBuilder.group(Api, "contratos", (handlers) =>
  handlers
    .handle("subirDocumento", ({ params, payload }) =>
      CurrentUser.use((u) =>
        casos.subirDocumento({ contractId: params.id, actorId: u.id, partes: payload })
      ).pipe(Effect.tapCause(() => drenarElCuerpo(TOPE_DEL_CONTRATO)))
    )
    .handle("documento", ({ params }) => descarga(params.id))
    .handle("documentoParaElNotario", ({ params }) => descarga(params.id))
    .handle("confirmarDocumento", ({ params, payload }) =>
      CurrentUser.use((u) =>
        casos.confirmarDocumento({
          contractId: params.id,
          actorId: u.id,
          sha256Hash: payload.sha256Hash
        })
      )
    )
);
