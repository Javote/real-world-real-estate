import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const PasskeysLive = HttpApiBuilder.group(Api, "passkeys", (handlers) =>
  handlers
    .handle("listar", () => CurrentUser.use((u) => casos.listar(u.id)))
    .handle("opcionesDeRegistro", () => CurrentUser.use((u) => casos.opcionesDeRegistro(u)))
    .handle("registrar", ({ payload }) =>
      CurrentUser.use((u) => casos.registrar({ userId: u.id, respuesta: payload }))
    )
    .handle("revocar", ({ params }) =>
      CurrentUser.use((u) => casos.revocar({ userId: u.id, id: params.id }))
    )
);
