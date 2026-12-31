import { Context, Effect, Layer } from "effect";
import { entorno, type Entorno as Variables } from "../config.js";

/**
 * `entorno()` como servicio, leído en cada acceso como el resto de la API: un runtime armado al
 * arrancar no lo congela. No es el `Config` de Effect: el schema sigue siendo uno, el de `config.ts`.
 */
export class Entorno extends Context.Service<
  Entorno,
  { readonly leer: Effect.Effect<Variables> }
>()("@plataforma/api/Entorno") {
  static readonly layer = Layer.succeed(Entorno, { leer: Effect.sync(() => entorno()) });

  /** Lo que `entorno()` daría con estas variables: sin ninguna, los defaults. */
  static readonly layerTest = (env: NodeJS.ProcessEnv = {}) =>
    Layer.succeed(Entorno, { leer: Effect.sync(() => entorno(env)) });
}
