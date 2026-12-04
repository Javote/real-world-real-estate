import type { Notification, NotificationQuery, UnreadCount } from "@plataforma/shared";
import { DateTime, Effect } from "effect";
import { Db } from "../../platform/servicios/db.js";
import { ERRORES, type ErrorDeApi } from "../../platform/servicios/errores.js";
import * as q from "./queries.js";
import { aNotificacion } from "./rules.js";

export const noLeidas = (userId: string): Effect.Effect<UnreadCount, never, Db> =>
  Db.use((db) => db.consulta((k) => q.noLeidas(k, userId))).pipe(
    Effect.map((unread) => ({ unread }))
  );

/** Marcar dos veces no es error: la segunda no cambia nada y contesta igual. */
export const marcarLeida = Effect.fnUntraced(function* (input: {
  id: string;
  userId: string;
}): Effect.fn.Return<void, ErrorDeApi<"NOT_FOUND">, Db> {
  const db = yield* Db;
  const ahora = yield* DateTime.nowAsDate;
  const marcada = yield* db.consulta((k) => q.marcarLeida(k, input.id, input.userId, ahora));
  if (marcada.numUpdatedRows > 0n) return;
  if (!(yield* db.consulta((k) => q.existeDelUsuario(k, input.id, input.userId)))) {
    return yield* new ERRORES.NOT_FOUND();
  }
});

export const delInvestor = (input: {
  userId: string;
  filtro: NotificationQuery;
}): Effect.Effect<Notification[], never, Db> =>
  Db.use((db) => db.consulta((k) => q.delUsuario(k, input.userId, input.filtro))).pipe(
    Effect.map((filas) => filas.map(aNotificacion))
  );
