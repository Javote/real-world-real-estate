import { Api, CurrentUser, Esquemas } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { conStatus } from "../../platform/con-status.js";
import { drenarElCuerpo } from "../../platform/recibir-archivos.js";
import * as casos from "./casos.js";
import { subir, TOPE_DE_LA_SUBIDA } from "./subir.js";

export const EvidenceLive = HttpApiBuilder.group(Api, "evidence", (handlers) =>
  handlers
    .handle("detalle", ({ params }) => casos.detalle(params.id))
    .handle("descargar", ({ params }) =>
      Effect.map(casos.descargar(params.id), ({ contenido, mimeType, nombre }) =>
        HttpServerResponse.raw(contenido, {
          contentType: mimeType,
          headers: {
            "content-disposition": `attachment; filename="${encodeURIComponent(nombre)}"`
          }
        })
      )
    )
    .handle("actualizar", ({ params, payload }) =>
      CurrentUser.use((u) => casos.actualizar({ id: params.id, cambio: payload, actorId: u.id }))
    )
    .handle("reconciliar", () => casos.reconciliar())
    .handle("anclar", ({ params }) =>
      CurrentUser.use((u) => casos.anclar({ id: params.id, actorId: u.id })).pipe(
        Effect.flatMap(({ evento, nuevo }) =>
          conStatus(nuevo ? 201 : 200, Esquemas.OnChainEvent, evento)
        )
      )
    )
    .handle("borrar", ({ params }) =>
      CurrentUser.use((u) => casos.borrar({ id: params.id, actorId: u.id }))
    )
    .handle("prueba", ({ params }) => casos.prueba(params))
    .handle("archivos", ({ params }) => casos.archivos(params.bundleId))
    .handle("subir", ({ params, payload }) =>
      CurrentUser.use((u) =>
        subir({ projectId: params.id, stageId: params.stageId, actorId: u.id, partes: payload })
      ).pipe(Effect.tapCause(() => drenarElCuerpo(TOPE_DE_LA_SUBIDA)))
    )
);
