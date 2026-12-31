import { Api, CurrentUser } from "@plataforma/shared/http-api";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

export const ProfileLive = HttpApiBuilder.group(Api, "profile", (handlers) =>
  handlers
    .handle("leer", () => CurrentUser.use((u) => casos.leer(u.id)))
    .handle("actualizar", ({ payload }) =>
      CurrentUser.use((u) => casos.actualizar({ userId: u.id, fullName: payload.fullName }))
    )
    .handle("preferencias", ({ payload }) =>
      CurrentUser.use((u) => casos.preferencias({ userId: u.id, cambios: payload }))
    )
);
