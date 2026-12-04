import { Effect } from "effect";
import { capaDeProduccion, type Servicios } from "../../src/platform/servicios/correr.js";

/** Un caso de uso con los servicios de producción, sin pasar por el router. */
export const correrCaso = <A, E>(caso: Effect.Effect<A, E, Servicios>) =>
  Effect.runPromise(caso.pipe(Effect.provide(capaDeProduccion)));

/** El error con tag con que falló el caso; si termina bien, el test se pone rojo. */
export const errorDelCaso = <A, E>(caso: Effect.Effect<A, E, Servicios>) =>
  correrCaso(Effect.flip(caso));
