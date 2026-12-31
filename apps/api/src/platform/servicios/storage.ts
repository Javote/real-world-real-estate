import type { Readable } from "node:stream";
import { Context, Effect, Exit, Layer } from "effect";
import { type StoragePort, storage } from "../../lib/storage.js";

/** El storage de `lib/storage.ts`, como efectos: una falla del disco o de R2 es un defecto. */
export interface ServicioStorage {
  guardar(
    entrada: Parameters<StoragePort["put"]>[0]
  ): Effect.Effect<Awaited<ReturnType<StoragePort["put"]>>>;
  leer(ref: string): Effect.Effect<Readable>;
  existe(ref: string): Effect.Effect<boolean>;
  borrar(ref: string): Effect.Effect<void>;
}

export class Storage extends Context.Service<Storage, ServicioStorage>()(
  "@plataforma/api/Storage"
) {
  static readonly layer = Layer.succeed(Storage, {
    guardar: (entrada) => Effect.promise(() => storage.put(entrada)),
    leer: (ref) => Effect.promise(() => storage.read(ref)),
    existe: (ref) => Effect.promise(() => storage.exists(ref)),
    borrar: (ref) => Effect.promise(() => storage.remove(ref))
  });
}

/** Guarda un archivo que se borra al cerrar el scope si lo que lo pidió falló. */
export const guardarSiSale = Effect.fnUntraced(function* (
  entrada: Parameters<StoragePort["put"]>[0],
  alFallarLaLimpieza: string
) {
  const storage = yield* Storage;
  return yield* Effect.acquireRelease(storage.guardar(entrada), ({ storageRef }, salida) =>
    Exit.isSuccess(salida)
      ? Effect.void
      : storage
          .borrar(storageRef)
          .pipe(
            Effect.catchDefect((defecto) =>
              Effect.sync(() => console.error(alFallarLaLimpieza, defecto))
            )
          )
  );
});
