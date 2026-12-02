import type { AuditAction, AuditEntityType } from "@plataforma/shared";
import { createId } from "../db/id.js";
import type { Database } from "../db/types.js";
import {
  type Expression,
  type ExpressionBuilder,
  type Kysely,
  type SqlBool,
  sql
} from "../lib/kysely.js";
import { agenteActual } from "./canal.js";

/** Contra qué se escribe: `db` o una transacción abierta con `db.transaction()`. */
export type Ejecutor = Kysely<Database>;

export type EntradaDeAudit = {
  actorUserId?: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  metadata?: Record<string, unknown>;
};

/**
 * La fila de audit, sin ejecutar: `await audit(trx, entrada).execute()` adentro de una transacción, o
 * `enLote(mutacion, audit(db, entrada))` para que viaje en el mismo `batch` que lo que audita.
 */
export function audit(ejecutor: Ejecutor, entrada: EntradaDeAudit) {
  return ejecutor.insertInto("AuditLog").values(filaDeAudit(entrada));
}

/**
 * La misma fila, pero entra solo si la sentencia anterior del `enLote` cambió una fila: va después del
 * `UPDATE` que reclama, y si el reclamo lo ganó otro no queda audit (SPEC-618).
 */
export function auditSiGano(ejecutor: Ejecutor, entrada: EntradaDeAudit) {
  return auditDonde(ejecutor, entrada, () => sql<SqlBool>`changes() = 1`);
}

/**
 * La fila entra solo si `condicion` se cumple al correr la sentencia. Con `id` propio, otra sentencia
 * del mismo lote puede depender de que este audit haya entrado.
 */
export function auditDonde(
  ejecutor: Ejecutor,
  entrada: EntradaDeAudit,
  condicion: (eb: ExpressionBuilder<Database, never>) => Expression<SqlBool>,
  id: string = createId()
) {
  const fila = { ...filaDeAudit(entrada), id };
  const columnas = Object.keys(fila) as (keyof typeof fila)[];
  return ejecutor
    .insertInto("AuditLog")
    .columns(columnas)
    .expression(
      ejecutor.selectNoFrom((eb) => columnas.map((c) => eb.val(fila[c]).as(c))).where(condicion)
    );
}

// El canal y el token salen del contexto de la request (SPEC-701 R5). El nombre viaja junto al id:
// una clave vencida se borra de `ApiKey`, y el audit tiene que seguir diciendo cuál fue.
function filaDeAudit(entrada: EntradaDeAudit) {
  const agente = agenteActual();
  const metadata = agente
    ? { ...entrada.metadata, agente: { tokenId: agente.tokenId, nombre: agente.nombre } }
    : entrada.metadata;
  return {
    id: createId(),
    actorUserId: entrada.actorUserId ?? null,
    action: entrada.action,
    entityType: entrada.entityType,
    entityId: entrada.entityId,
    metadataJson: metadata ? JSON.stringify(metadata) : null,
    canal: agente ? ("agente" as const) : ("web" as const),
    createdAt: new Date()
  };
}
