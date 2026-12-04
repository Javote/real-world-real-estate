import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const UsersLive = HttpApiBuilder.group(Api, "users", (handlers) =>
  handlers
    .handle("listar", () => casos.listar())
    .handle("crear", ({ payload }) =>
      CurrentUser.use((u) => casos.crear({ alta: payload, actorId: u.id }))
    )
    .handle("porId", ({ params }) => casos.porId(params.id))
    .handle("actualizar", ({ params, payload }) =>
      CurrentUser.use((u) => casos.actualizar({ id: params.id, cambios: payload, actorId: u.id }))
    )
    .handle("borrar", ({ params }) =>
      CurrentUser.use((u) => casos.borrar({ id: params.id, actorId: u.id }))
    )
);
