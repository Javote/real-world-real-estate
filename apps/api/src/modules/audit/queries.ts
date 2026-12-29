import type { Ejecutor } from "../../platform/audit.js";

/** Las últimas 200 filas, de la más nueva a la más vieja. */
export const ultimas = (e: Ejecutor) =>
  e
    .selectFrom("AuditLog")
    .select(["id", "actorUserId", "action", "entityType", "entityId", "metadataJson", "createdAt"])
    .orderBy("createdAt", "desc")
    .limit(200)
    .execute();

export const aceptacionesConfirmadas = (e: Ejecutor) =>
  e
    .selectFrom("OnChainEvent")
    .select(["createdAt", "blockTimestamp"])
    .where("eventType", "=", "INVITATION_ACCEPTED")
    .where("status", "=", "Confirmed")
    // Un `Confirmed` siempre tiene bloque: lo exige la base (`0016_dominios_de_estado.sql`).
    .$narrowType<{ blockTimestamp: Date }>()
    .execute();
