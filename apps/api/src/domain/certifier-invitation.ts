import type { InvitationStatus } from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import { db } from "../lib/db.js";

type Filtro =
  | { projectId: string }
  | { certifierId: string; soloPendientes: true }
  | { id: string };

export async function listarInvitacionesACertificar(
  filtro: Filtro
): Promise<(typeof Esquemas.InvitacionACertificar.Type)[]> {
  let query = db
    .selectFrom("CertifierInvitation")
    .innerJoin("Project", "Project.id", "CertifierInvitation.projectId")
    .innerJoin("User", "User.id", "CertifierInvitation.certifierId")
    .select([
      "CertifierInvitation.id as id",
      "CertifierInvitation.projectId as projectId",
      "Project.name as projectName",
      "CertifierInvitation.certifierId as certifierId",
      "User.fullName as certifierName",
      "CertifierInvitation.status as status",
      "CertifierInvitation.createdAt as createdAt",
      "CertifierInvitation.respondedAt as respondedAt"
    ])
    .orderBy("CertifierInvitation.createdAt", "desc");

  if ("id" in filtro) query = query.where("CertifierInvitation.id", "=", filtro.id);
  else if ("projectId" in filtro)
    query = query.where("CertifierInvitation.projectId", "=", filtro.projectId);
  else
    query = query
      .where("CertifierInvitation.certifierId", "=", filtro.certifierId)
      .where("CertifierInvitation.status", "=", "pending");

  const filas = await query.$narrowType<{ status: InvitationStatus }>().execute();
  return filas.map((fila) => ({
    ...fila,
    respondedAt: fila.respondedAt === null ? null : new Date(fila.respondedAt)
  }));
}
