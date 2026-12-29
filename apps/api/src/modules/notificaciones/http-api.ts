import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const NotificacionesLive = HttpApiBuilder.group(Api, "notificaciones", (handlers) =>
  handlers
    .handle("noLeidas", () => CurrentUser.use((u) => casos.noLeidas(u.id)))
    .handle("marcarLeida", ({ params }) =>
      CurrentUser.use((u) => casos.marcarLeida({ id: params.id, userId: u.id }))
    )
    .handle("delInvestor", ({ query }) =>
      CurrentUser.use((u) => casos.delInvestor({ userId: u.id, filtro: query }))
    )
);
