import type { AuditLogQuery } from "@plataforma/shared";
import { db } from "../lib/db.js";
import type { auditScope } from "../middlewares/auth.js";

type Alcance = (eb: Parameters<typeof auditScope>[0]) => ReturnType<typeof auditScope>;

/** Una página del audit log, del más nuevo al más viejo, con lo que cada rol puede ver. */
export async function paginaDelHistorial(input: AuditLogQuery, alcance: Alcance) {
  let query = db
    .selectFrom("AuditLog")
    .leftJoin("User", "User.id", "AuditLog.actorUserId")
    .where((eb) => alcance(eb))
    .select([
      "AuditLog.id as id",
      "AuditLog.action as action",
      "AuditLog.entityType as entityType",
      "AuditLog.entityId as entityId",
      "AuditLog.metadataJson as metadataJson",
      "AuditLog.createdAt as createdAt",
      "User.fullName as actorName",
      "User.role as actorRole"
    ])
    .orderBy("AuditLog.createdAt", "desc")
    .limit(input.limit);

  if (input.category) {
    query = query.where("AuditLog.entityType", "=", input.category);
  }
  if (input.cursor) {
    query = query.where("AuditLog.createdAt", "<", new Date(input.cursor));
  }

  const items = await conTxidDeLaTransicion(await query.execute());
  const ultima = items.at(-1);

  return {
    items,
    nextCursor: ultima ? new Date(ultima.createdAt).toISOString() : null
  };
}

async function conTxidDeLaTransicion<
  T extends { entityType: string; entityId: string; metadataJson: string | null; createdAt: Date }
>(items: T[]): Promise<T[]> {
  const sinTxid = new Map<T, { to: string; [k: string]: unknown }>();
  for (const item of items) {
    if (item.entityType !== "Stage" || !item.metadataJson) continue;
    const meta = JSON.parse(item.metadataJson) as { to?: string; txid?: string | null };
    if (meta.to && !meta.txid) sinTxid.set(item, { ...meta, to: meta.to });
  }
  if (sinTxid.size === 0) return items;

  const eventos = await db
    .selectFrom("OnChainEvent")
    .select(["stageId", "toState", "txid", "createdAt"])
    .where("eventType", "=", "STAGE_TRANSITION")
    .where("txid", "is not", null)
    .where("stageId", "in", [...new Set([...sinTxid.keys()].map((i) => i.entityId))])
    .orderBy("createdAt", "desc")
    .execute();

  return items.map((item) => {
    const meta = sinTxid.get(item);
    if (!meta) return item;
    const evento = eventos.find(
      (e) =>
        e.stageId === item.entityId &&
        e.toState === meta.to &&
        new Date(e.createdAt).getTime() <= new Date(item.createdAt).getTime()
    );
    return evento
      ? { ...item, metadataJson: JSON.stringify({ ...meta, txid: evento.txid }) }
      : item;
  });
}
