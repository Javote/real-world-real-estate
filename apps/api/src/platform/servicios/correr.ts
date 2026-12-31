import { Cause, type Effect, Exit, Layer, ManagedRuntime } from "effect";
import { Anchor } from "./anchor.js";
import { Audit } from "./audit.js";
import { Db } from "./db.js";
import { Notify } from "./notify.js";
import { Storage } from "./storage.js";

/** Lo que un caso de uso puede pedir. La hora es el `Clock` de Effect, que no hace falta proveer. */
export type Servicios = Db | Audit | Notify | Anchor | Storage;

export const capaDeProduccion: Layer.Layer<Servicios> = Layer.mergeAll(
  Audit.layer,
  Notify.layer,
  Anchor.layer,
  Storage.layer
).pipe(Layer.provideMerge(Db.layer));

const runtime = ManagedRuntime.make(capaDeProduccion);

/**
 * Corre un caso desde una ruta Express que todavía no se mudó. Un defecto se vuelve a tirar tal cual,
 * para que `errorHandler` responda como antes. El `AsyncLocalStorage` del canal y el de OTel cruzan la
 * fibra: Effect la retoma en el contexto async en que cedió.
 */
export async function correr<A>(efecto: Effect.Effect<A, never, Servicios>): Promise<A> {
  const exit = await runtime.runPromiseExit(efecto);
  if (Exit.isSuccess(exit)) return exit.value;
  throw Cause.squash(exit.cause);
}
