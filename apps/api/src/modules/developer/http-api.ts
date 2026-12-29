import { Api, CurrentUser, Esquemas, TOPE_DE_LA_PORTADA } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { conStatus } from "../../platform/con-status.js";
import { drenarElCuerpo } from "../../platform/recibir-archivos.js";
import { crear } from "./alta.js";
import * as casos from "./casos.js";
import * as portada from "./portada.js";

export const DeveloperLive = HttpApiBuilder.group(Api, "developer", (handlers) =>
  handlers
    .handle("proyectos", () => CurrentUser.use(casos.proyectos))
    .handle("crear", ({ payload }) =>
      CurrentUser.use((u) => crear({ alta: payload, actorId: u.id }))
    )
    .handle("proyecto", ({ params }) => casos.proyecto(params.id))
    .handle("avance", () => CurrentUser.use(casos.avance))
    .handle("documentos", ({ query }) => CurrentUser.use((u) => casos.documentos(u, query.status)))
    .handle("anclarDocumento", ({ payload }) =>
      CurrentUser.use((u) =>
        casos.anclarDocumento({ evidenceId: payload.evidenceId, actorId: u.id })
      ).pipe(
        Effect.flatMap(({ evento, nuevo }) =>
          conStatus(nuevo ? 201 : 200, Esquemas.OnChainEvent, evento)
        )
      )
    )
    .handle("historial", ({ query }) => CurrentUser.use((u) => casos.historial(u, query)))
    .handle("kpis", () => CurrentUser.use(casos.kpis))
    .handle("geocodificar", ({ query }) => casos.geocodificar(query.q))
    .handle("cargarPortada", ({ params, payload }) =>
      CurrentUser.use((u) =>
        portada.cargar({ projectId: params.id, actorId: u.id, partes: payload })
      ).pipe(Effect.tapCause(() => drenarElCuerpo(TOPE_DE_LA_PORTADA)))
    )
    .handle("portada", ({ params }) =>
      Effect.map(portada.leer(params.id), ({ contenido, mimeType }) =>
        HttpServerResponse.raw(contenido, {
          contentType: mimeType,
          headers: {
            "cache-control": "public, max-age=31536000, immutable",
            "cross-origin-resource-policy": "cross-origin"
          }
        })
      )
    )
);
