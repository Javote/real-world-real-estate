import { Context, Layer } from "effect";
import { type Entorno, entorno } from "../config.js";

/** El entorno de `entorno()`, leído al construir la capa. */
export class Config extends Context.Service<Config, Entorno>()("@plataforma/api/Config") {
  static readonly layer = Layer.sync(Config, () => entorno());

  /** Lo que `entorno()` daría con estas variables: sin ninguna, los defaults. */
  static readonly layerTest = (env: NodeJS.ProcessEnv = {}) => Layer.succeed(Config, entorno(env));
}
