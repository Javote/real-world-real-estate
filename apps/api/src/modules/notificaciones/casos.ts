import {
  err,
  type Notification,
  type NotificationQuery,
  ok,
  type Result,
  type UnreadCount
} from "@plataforma/shared";
import type { Contexto } from "../../platform/contexto.js";
import * as q from "./queries.js";
import { aNotificacion } from "./rules.js";

export async function noLeidas(deps: Pick<Contexto, "db">, userId: string): Promise<UnreadCount> {
  return { unread: await q.noLeidas(deps.db, userId) };
}

/** Marcar dos veces no es error: la segunda no cambia nada y contesta igual. */
export async function marcarLeida(
  deps: Pick<Contexto, "db" | "clock">,
  input: { id: string; userId: string }
): Promise<Result<void, "NOT_FOUND">> {
  const marcada = await q.marcarLeida(deps.db, input.id, input.userId, deps.clock());
  if (marcada.numUpdatedRows > 0n) return ok(undefined);
  return (await q.existeDelUsuario(deps.db, input.id, input.userId))
    ? ok(undefined)
    : err("NOT_FOUND");
}

export async function delInvestor(
  deps: Pick<Contexto, "db">,
  input: { userId: string; filtro: NotificationQuery }
): Promise<Notification[]> {
  return (await q.delUsuario(deps.db, input.userId, input.filtro)).map(aNotificacion);
}
