import type { Evento } from "@plataforma/shared";
import type { Database } from "../db/types.js";
import type { Updateable, UpdateQueryBuilder, UpdateResult } from "../lib/kysely.js";
import type { Ejecutor } from "./audit.js";

export type TablaConStatus = {
  [T in keyof Database]: Database[T] extends { status: unknown } ? T : never;
}[keyof Database];

/**
 * La transición de una fila, sin ejecutar: `SET status = evento.hacia WHERE id = ? AND status IN
 * evento.desde`. Lo gana una sola escritura; quien pierde no cambia ninguna fila. Va primero en el
 * `enLote`, y lo que depende de ella va después con `changes() = 1` (SPEC-618).
 */
export function transicionar<T extends TablaConStatus>(
  ejecutor: Ejecutor,
  tabla: T,
  id: string,
  evento: Evento<string>,
  extra?: Omit<Updateable<Database[T]>, "status">
): UpdateQueryBuilder<Database, T, T, UpdateResult> {
  // Kysely no resuelve `where("status", …)` sobre una tabla genérica: se arma sobre una concreta.
  const consulta = ejecutor.updateTable(tabla as "Unit");
  return consulta
    .set({ ...extra, status: evento.hacia })
    .where("id", "=", id)
    .where("status", "in", [...evento.desde]) as unknown as UpdateQueryBuilder<
    Database,
    T,
    T,
    UpdateResult
  >;
}
