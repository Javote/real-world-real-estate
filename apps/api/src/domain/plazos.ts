import { AVISO_DEL_PLAZO_MS, plazoVencido } from "@plataforma/shared";
import { db } from "../lib/db.js";
import { notifyUnaVezPorEtapa } from "../platform/notify.js";

/**
 * Avisa a los developers de cada etapa sin completar que su plazo está por vencer o que ya venció
 * (SPEC-902, decisión 11). Cada aviso sale una vez por etapa y persona. Devuelve cuántos salieron.
 */
export async function avisarPlazos(): Promise<number> {
  const ahora = Date.now();
  const etapas = await db
    .selectFrom("StagePolicy")
    .innerJoin("Stage", "Stage.id", "StagePolicy.stageId")
    .innerJoin("ProjectMember", "ProjectMember.projectId", "Stage.projectId")
    .select([
      "Stage.id as stageId",
      "Stage.name as stageName",
      "StagePolicy.deadline as deadline",
      "ProjectMember.userId as userId"
    ])
    .where("ProjectMember.membershipRole", "=", "developer")
    .where("Stage.state", "!=", "Completed")
    .where("StagePolicy.deadline", ">", 0)
    .where("StagePolicy.deadline", "<=", ahora + AVISO_DEL_PLAZO_MS)
    .execute();

  let avisos = 0;
  for (const { stageId, stageName, deadline, userId } of etapas) {
    const nuevas = await notifyUnaVezPorEtapa(db, {
      userId,
      category: "stage",
      titleKey: plazoVencido(deadline, ahora)
        ? "notifications.stage.overdue"
        : "notifications.stage.dueSoon",
      params: { stageId, stageName }
    }).execute();
    avisos += nuevas.length;
  }
  return avisos;
}
