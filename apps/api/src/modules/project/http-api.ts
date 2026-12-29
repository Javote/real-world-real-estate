import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";
import * as obra from "./obra.js";

export const ProjectLive = HttpApiBuilder.group(Api, "project", (handlers) =>
  handlers
    .handle("listar", ({ query }) => CurrentUser.use((u) => casos.listar(query, u)))
    .handle("crear", ({ payload }) =>
      CurrentUser.use((u) => casos.crear({ alta: payload, actorId: u.id }))
    )
    .handle("detalle", ({ params }) => CurrentUser.use((u) => casos.detalle(params.id, u)))
    .handle("actualizar", ({ params, payload }) =>
      CurrentUser.use((u) => casos.actualizar({ id: params.id, cambio: payload, actorId: u.id }))
    )
    .handle("borrar", ({ params }) =>
      CurrentUser.use((u) => casos.borrar({ id: params.id, actorId: u.id }))
    )
    .handle("miembros", ({ params }) => CurrentUser.use((u) => casos.miembros(params.id, u)))
    .handle("agregarMiembro", ({ params, payload }) =>
      CurrentUser.use((u) =>
        casos.agregarMiembro({
          projectId: params.id,
          userId: payload.userId,
          membershipRole: payload.membershipRole,
          actorId: u.id
        })
      )
    )
    .handle("invitarCertifier", ({ params, payload }) =>
      CurrentUser.use((u) =>
        casos.invitarCertifier({
          projectId: params.id,
          certifierId: payload.certifierId,
          actorId: u.id
        })
      )
    )
    .handle("invitacionesACertificar", ({ params }) => casos.invitacionesACertificar(params.id))
    .handle("documentos", ({ params }) => casos.documentos(params.id))
    .handle("edificio", ({ params }) => casos.edificio(params.id))
    .handle("developer", ({ params }) => casos.developer(params.id))
    .handle("etapas", ({ params }) => obra.etapas(params.id))
    .handle("etapa", ({ params }) => obra.etapa({ projectId: params.id, stageId: params.stageId }))
    .handle("reintentarAnclaje", ({ params }) =>
      CurrentUser.use((u) =>
        obra.reintentarAnclaje({ projectId: params.id, stageId: params.stageId, actorId: u.id })
      )
    )
);
