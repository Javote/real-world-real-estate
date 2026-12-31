import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const DisputasLive = HttpApiBuilder.group(Api, "disputas", (handlers) =>
  handlers
    .handle("abrir", ({ payload }) =>
      CurrentUser.use((u) =>
        casos.abrir({ stageId: payload.stageId, reason: payload.reason, actorId: u.id })
      )
    )
    .handle("listar", ({ query }) =>
      casos.listar({ projectId: query.projectId, status: query.status })
    )
    .handle("resolver", ({ params, payload }) =>
      CurrentUser.use((u) =>
        casos.resolver({
          id: params.id,
          outcome: payload.outcome,
          resolution: payload.resolution,
          actorId: u.id
        })
      )
    )
);
