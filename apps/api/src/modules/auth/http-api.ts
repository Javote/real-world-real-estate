import { Api, CurrentUser, SinSesion } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import * as casos from "./casos.js";

/** Un `null` del caso es una sesión que no hay: el 401 con la forma de oRPC. */
const oSinSesion =
  (message: string) =>
  <T, E, R>(efecto: Effect.Effect<T | null, E, R>) =>
    Effect.flatMap(efecto, (valor) =>
      valor === null ? Effect.fail(new SinSesion.Clase({ message })) : Effect.succeed(valor)
    );

export const AuthLive = HttpApiBuilder.group(Api, "auth", (handlers) =>
  handlers
    .handle("ingresar", ({ payload }) =>
      casos.ingresar(payload).pipe(oSinSesion("Invalid credentials"))
    )
    .handle("yo", () => CurrentUser.use((u) => casos.yo(u.id)).pipe(oSinSesion("User not active")))
);
