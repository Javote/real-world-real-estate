import { Context, Effect, Layer } from "effect";
import { type Sesion, sesionDesde } from "../../middlewares/auth.js";
import { ERRORES } from "./errores.js";

/** Quién pide: la `Sesion` de `sesionDesde`, la única costura de auth. */
export class CurrentUser extends Context.Service<CurrentUser, Sesion>()(
  "@plataforma/api/CurrentUser"
) {
  /** Sin sesión válida falla con `UNAUTHORIZED` y el mismo mensaje que el 401 de hoy. */
  static readonly layer = (authorization: string | undefined) =>
    Layer.effect(
      CurrentUser,
      Effect.gen(function* () {
        const sesion = yield* Effect.promise(() => sesionDesde(authorization));
        if ("rechazo" in sesion) {
          return yield* new ERRORES.UNAUTHORIZED({ message: sesion.rechazo });
        }
        return sesion;
      })
    );

  static readonly layerTest = (sesion: Sesion) => Layer.succeed(CurrentUser, sesion);
}
