import { Clock as ClockDeEffect, Context, Effect, Layer } from "effect";

export class Clock extends Context.Service<Clock, { readonly ahora: Effect.Effect<Date> }>()(
  "@plataforma/api/Clock"
) {
  // Sobre el reloj de Effect: el `TestClock` también lo mueve.
  static readonly layer = Layer.succeed(Clock, {
    ahora: Effect.map(ClockDeEffect.currentTimeMillis, (ms) => new Date(ms))
  });

  /** La forma de `Contexto.clock`: un test le pasa una fecha fija. */
  static readonly layerTest = (reloj: () => Date) =>
    Layer.succeed(Clock, { ahora: Effect.sync(reloj) });
}
