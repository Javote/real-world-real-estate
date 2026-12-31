import { Effect } from "effect";
import { codigoDeRestriccion } from "../../middlewares/errorHandler.js";

/**
 * Una restricción de la base que es un resultado del dominio, como su error: `repetido` es un índice
 * único y `sinReferencia`, una clave foránea. La que no se nombra sigue siendo un defecto.
 */
export const siChoca =
  <E1 = never, E2 = never>(casos: { repetido?: () => E1; sinReferencia?: () => E2 }) =>
  <A, E, R>(efecto: Effect.Effect<A, E, R>): Effect.Effect<A, E | E1 | E2, R> =>
    Effect.catchDefect(efecto, (defecto) => {
      const codigo = codigoDeRestriccion(defecto);
      const error =
        codigo === "SQLITE_CONSTRAINT_UNIQUE"
          ? casos.repetido
          : codigo === "SQLITE_CONSTRAINT_FOREIGNKEY"
            ? casos.sinReferencia
            : undefined;
      return error ? Effect.fail(error()) : Effect.die(defecto);
    });
