import type { NotificationCategory } from "@plataforma/shared";
import { createId } from "../db/id.js";
import { sql } from "../lib/kysely.js";
import type { Ejecutor } from "./audit.js";

export type EntradaDeNotificacion = {
  userId: string;
  category: NotificationCategory;
  titleKey: string;
  params?: Record<string, string | number>;
  unitId?: string | null;
};

/** Al menos una: una lista vacía no es un INSERT. */
export type EntradasDeNotificacion =
  | EntradaDeNotificacion
  | readonly [EntradaDeNotificacion, ...EntradaDeNotificacion[]];

/**
 * Una notificación, o varias en un solo INSERT, sin ejecutar, como `audit`: viaja en el mismo
 * `enLote` que la mutación que avisa y, si falla, la deshace (SPEC-613 §La decisión). En un flujo que
 * ancla, va en el lote que guarda el resultado del anclaje, no antes.
 */
export function notify(ejecutor: Ejecutor, entradas: EntradasDeNotificacion) {
  const lista: readonly EntradaDeNotificacion[] = Array.isArray(entradas)
    ? entradas
    : [entradas as EntradaDeNotificacion];
  return ejecutor.insertInto("Notification").values(lista.map(filaDeNotificacion));
}

/** Una, solo si la sentencia anterior del `enLote` cambió una fila, como `auditSiGano`. */
export function notifySiGano(ejecutor: Ejecutor, entrada: EntradaDeNotificacion) {
  const fila = filaDeNotificacion(entrada);
  const columnas = Object.keys(fila) as (keyof typeof fila)[];
  return ejecutor
    .insertInto("Notification")
    .columns(columnas)
    .expression(
      ejecutor
        .selectNoFrom((eb) => columnas.map((c) => eb.val(fila[c]).as(c)))
        .where(sql<number>`changes()`, "=", 1)
    );
}

/** Una, solo si esa persona no recibió ya la misma clave por la misma etapa, leída o no. */
export function notifyUnaVezPorEtapa(
  ejecutor: Ejecutor,
  entrada: EntradaDeNotificacion & { params: { stageId: string } }
) {
  const fila = filaDeNotificacion(entrada);
  const columnas = Object.keys(fila) as (keyof typeof fila)[];
  return ejecutor
    .insertInto("Notification")
    .columns(columnas)
    .expression(
      ejecutor
        .selectNoFrom((eb) => columnas.map((c) => eb.val(fila[c]).as(c)))
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom("Notification as previa")
                .select("previa.id")
                .where("previa.userId", "=", entrada.userId)
                .where("previa.titleKey", "=", entrada.titleKey)
                .where(
                  sql<string>`json_extract("previa"."paramsJson", '$.stageId')`,
                  "=",
                  entrada.params.stageId
                )
            )
          )
        )
    )
    .returning("id");
}

function filaDeNotificacion(e: EntradaDeNotificacion) {
  return {
    id: createId(),
    userId: e.userId,
    category: e.category,
    titleKey: e.titleKey,
    paramsJson: e.params ? JSON.stringify(e.params) : null,
    unitId: e.unitId ?? null,
    readAt: null,
    createdAt: new Date()
  };
}
