import type { Evento } from "@plataforma/shared";
import { Cause, Context, Effect, Exit, Layer, Schema } from "effect";
import type { Database, OnChainEventRow } from "../../db/types.js";
import { db, enLote } from "../../lib/db.js";
import type {
  Compilable,
  Kysely,
  Updateable,
  UpdateQueryBuilder,
  UpdateResult
} from "../../lib/kysely.js";
import { anclarConReclamo } from "../anclaje.js";
import { transicionar } from "../transicion.js";

/** Lo que tiró Kysely o libSQL, tal cual: un 409 por restricción sigue saliendo de `errorHandler`. */
export class ErrorDeDb extends Schema.TaggedError<ErrorDeDb>()("ErrorDeDb", {
  cause: Schema.Defect()
}) {}

type TablaConStatus = {
  [T in keyof Database]: Database[T] extends { status: unknown } ? T : never;
}[keyof Database];

// La misma de `lib/db.ts`, que no la exporta.
type FilasDe<T> = { [K in keyof T]: T[K] extends Compilable<infer O> ? O[] : never };

type PasosDelAnclaje<R, E1, R1, E2, R2> = {
  reclamar: Effect.Effect<R | undefined, E1, R1>;
  anclar: (reclamo: R) => Effect.Effect<OnChainEventRow, E2, R2>;
};

export interface ServicioDb {
  readonly kysely: Kysely<Database>;
  consulta<A>(f: (kysely: Kysely<Database>) => Promise<A>): Effect.Effect<A, ErrorDeDb>;
  /** `enLote` de `lib/db.ts`: un `batch`, un viaje, todo o nada. */
  enLote<const T extends readonly Compilable<unknown>[]>(
    ...consultas: T
  ): Effect.Effect<FilasDe<T>, ErrorDeDb>;
  /** `transicionar` de `platform/transicion.ts` sobre `kysely`: la consulta, sin ejecutar. */
  transicionar<T extends TablaConStatus>(
    tabla: T,
    id: string,
    evento: Evento<string>,
    extra?: Omit<Updateable<Database[T]>, "status">
  ): UpdateQueryBuilder<Database, T, T, UpdateResult>;
  /** `anclarConReclamo` de `platform/anclaje.ts` con pasos de Effect: `null` si el reclamo lo ganó otro. */
  anclarConReclamo<R, E1, R1, E2, R2>(
    paso: PasosDelAnclaje<R, E1, R1, E2, R2>
  ): Effect.Effect<{ reclamo: R; evento: OnChainEventRow } | null, E1 | E2, R1 | R2>;
}

const aErrorDeDb = (cause: unknown) => new ErrorDeDb({ cause });

function anclarConPasos<R, E1, R1, E2, R2>(paso: PasosDelAnclaje<R, E1, R1, E2, R2>) {
  return Effect.gen(function* () {
    const servicios = yield* Effect.context<R1 | R2>();
    // La causa del paso que falló vuelve entera: el error tipado, o el defecto tal cual.
    let causa: Cause.Cause<E1 | E2> = Cause.empty;
    const correr = async <A>(efecto: Effect.Effect<A, E1 | E2, R1 | R2>) => {
      const exit = await Effect.runPromiseExitWith(servicios)(efecto);
      if (Exit.isSuccess(exit)) return exit.value;
      causa = exit.cause;
      throw causa;
    };
    const exit = yield* Effect.promise(() =>
      anclarConReclamo({
        reclamar: () => correr(paso.reclamar),
        anclar: (reclamo) => correr(paso.anclar(reclamo))
      }).then(Exit.succeed, () => Exit.failCause(causa))
    );
    return yield* exit;
  });
}

function servicioSobre(kysely: Kysely<Database>): ServicioDb {
  return {
    kysely,
    consulta: (f) => Effect.tryPromise({ try: () => f(kysely), catch: aErrorDeDb }),
    enLote: (...consultas) =>
      Effect.tryPromise({ try: () => enLote(...consultas), catch: aErrorDeDb }),
    transicionar: (tabla, id, evento, extra) => transicionar(kysely, tabla, id, evento, extra),
    anclarConReclamo: anclarConPasos
  };
}

export class Db extends Context.Service<Db, ServicioDb>()("@plataforma/api/Db") {
  static readonly layer = Layer.sync(Db, () => servicioSobre(db));

  /**
   * Sobre otro Kysely, como un `Contexto` con su propio `db`. El lote sigue yendo por la conexión de
   * `lib/db.ts`: es la única que tiene `batch`.
   */
  static readonly layerTest = (kysely: Kysely<Database>) =>
    Layer.succeed(Db, servicioSobre(kysely));
}
