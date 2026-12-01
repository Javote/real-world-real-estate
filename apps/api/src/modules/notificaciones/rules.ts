import type { Notification } from "@plataforma/shared";
import type { FilaDeNotificacion } from "./queries.js";

/** La fila como sale al cliente: la clave y sus params, nunca la frase armada (regla 15). */
export function aNotificacion(fila: FilaDeNotificacion): Notification {
  return {
    id: fila.id,
    category: fila.category,
    titleKey: fila.titleKey,
    params: fila.paramsJson ? JSON.parse(fila.paramsJson) : {},
    unitId: fila.unitId,
    readAt: fila.readAt === null ? null : new Date(fila.readAt),
    createdAt: fila.createdAt
  };
}
