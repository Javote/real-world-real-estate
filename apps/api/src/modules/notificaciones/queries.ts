import type { NotificationCategory, NotificationId, UnitId } from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import type { Ejecutor } from "../../platform/audit.js";

export async function noLeidas(e: Ejecutor, userId: string): Promise<number> {
  const fila = await e
    .selectFrom("Notification")
    .select((eb) => eb.fn.countAll<number>().as("total"))
    .where("userId", "=", userId)
    .where("readAt", "is", null)
    .executeTakeFirstOrThrow();
  return Number(fila.total);
}

/** Marca solo si no estaba leída: la primera fecha de lectura es un hecho y no se pisa. */
export const marcarLeida = (e: Ejecutor, id: string, userId: string, ahora: Date) =>
  e
    .updateTable("Notification")
    .set({ readAt: ahora })
    .where("id", "=", id)
    .where("userId", "=", userId)
    .where("readAt", "is", null)
    .executeTakeFirst();

export const existeDelUsuario = (e: Ejecutor, id: string, userId: string) =>
  e
    .selectFrom("Notification")
    .select("id")
    .where("id", "=", id)
    .where("userId", "=", userId)
    .executeTakeFirst();

/** Las últimas 100 del usuario, de la más nueva a la más vieja. */
export function delUsuario(
  e: Ejecutor,
  userId: string,
  filtro: typeof Esquemas.FiltroDeNotificaciones.Type
) {
  let consulta = e
    .selectFrom("Notification")
    .select(["id", "category", "titleKey", "paramsJson", "unitId", "readAt", "createdAt"])
    .where("userId", "=", userId);
  if (filtro.unitId) consulta = consulta.where("unitId", "=", filtro.unitId);
  if (filtro.category) consulta = consulta.where("category", "=", filtro.category);
  return consulta
    .orderBy("createdAt", "desc")
    .limit(100)
    .$narrowType<{ id: NotificationId; category: NotificationCategory; unitId: UnitId | null }>()
    .execute();
}

export type FilaDeNotificacion = Awaited<ReturnType<typeof delUsuario>>[number];
