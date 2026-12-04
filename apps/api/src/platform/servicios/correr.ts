import { Cause, type Effect, Exit, Layer, ManagedRuntime, Option } from "effect";
import { Anchor } from "./anchor.js";
import { Audit } from "./audit.js";
import { Db } from "./db.js";
import type { ErrorDeApi } from "./errores.js";
import { Notify } from "./notify.js";

/** Lo que un caso de uso puede pedir. La hora es el `Clock` de Effect, que no hace falta proveer. */
export type Servicios = Db | Audit | Notify | Anchor;

export const capaDeProduccion: Layer.Layer<Servicios> = Layer.mergeAll(
  Audit.layer,
  Notify.layer,
  Anchor.layer
).pipe(Layer.provideMerge(Db.layer));

const runtime = ManagedRuntime.make(capaDeProduccion);

type ErroresDelContrato<E> = [E] extends [never]
  ? []
  : [errores: Record<E extends ErrorDeApi ? E["_tag"] : never, () => Error>];

/**
 * El puente de oRPC a Effect: corre el caso con los servicios de producción. Su error de `ERRORES`
 * sale como el error que el contrato declara con ese código (uno que no declara no compila), y un
 * defecto se vuelve a tirar tal cual, para que oRPC responda como antes. El `AsyncLocalStorage` del
 * canal y el de OTel cruzan la fibra: Effect la retoma en el contexto async en que cedió.
 */
export async function correr<A, E extends ErrorDeApi = never>(
  efecto: Effect.Effect<A, E, Servicios>,
  ...[errores]: ErroresDelContrato<E>
): Promise<A> {
  const exit = await runtime.runPromiseExit(efecto);
  if (Exit.isSuccess(exit)) return exit.value;
  const error = Cause.findErrorOption(exit.cause);
  // Un error tipado implica que `E` no es `never`: el contrato pasó sus errores.
  if (Option.isSome(error)) throw (errores as Record<string, () => Error>)[error.value._tag]!();
  throw Cause.squash(exit.cause);
}
