import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const WalletsLive = HttpApiBuilder.group(Api, "wallets", (handlers) =>
  handlers
    .handle("propia", () => CurrentUser.use((u) => casos.propia(u.id)))
    .handle("pedirMensaje", () => CurrentUser.use((u) => casos.pedirMensaje(u.id)))
    .handle("vincular", ({ payload }) =>
      CurrentUser.use((u) => casos.vincular({ userId: u.id, ...payload }))
    )
    .handle("revocar", ({ params }) =>
      CurrentUser.use((u) => casos.revocar({ userId: u.id, id: params.id }))
    )
);
