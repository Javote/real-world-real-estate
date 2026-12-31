import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";

/** Un éxito que no es el que el endpoint codifica solo: el handler lo codifica y lo manda. */
export const conStatus = <T>(status: number, esquema: Schema.Codec<T, unknown>, valor: T) =>
  Effect.map(Effect.orDie(Schema.encodeEffect(esquema)(valor)), (cuerpo) =>
    HttpServerResponse.jsonUnsafe(cuerpo, { status })
  );
