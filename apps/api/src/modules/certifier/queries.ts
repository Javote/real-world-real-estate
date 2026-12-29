import type { StageState } from "@plataforma/shared";
import { createId } from "../../db/id.js";
import { anclajeDeLaEvidencia } from "../../domain/anchoring.js";
import { ultimoBundlePorStage } from "../../domain/stage-transition.js";
import type { IdsDeProyectos } from "../../lib/db.js";
import { type SqlBool, sql } from "../../lib/kysely.js";
import type { Ejecutor } from "../../platform/audit.js";

export const estados = (e: Ejecutor, proyectos: IdsDeProyectos) =>
  e.selectFrom("Stage").select("state").where("projectId", "in", proyectos).execute();

export const asignaciones = (e: Ejecutor, proyectos: IdsDeProyectos) =>
  e
    .selectFrom("Stage")
    .innerJoin("Project", "Project.id", "Stage.projectId")
    .select([
      "Stage.id as stageId",
      "Stage.name as stageName",
      "Stage.sequenceOrder as sequenceOrder",
      "Project.name as projectName"
    ])
    .where("Stage.projectId", "in", proyectos)
    .where("Stage.state", "in", ["InProgress", "Observed"])
    .orderBy("Stage.sequenceOrder", "asc")
    .execute();

/** El proyecto de la etapa, como subconsulta: es el alcance que se reconcilia. */
export const proyectoDe = (e: Ejecutor, stageId: string) =>
  e.selectFrom("Stage").select("Stage.projectId").where("Stage.id", "=", stageId);

/** La etapa, su evidencia, el último paquete y su historia, en un solo viaje. */
export async function etapa(e: Ejecutor, id: string) {
  const [suya, evidence, bundle, history] = await Promise.all([
    e
      .selectFrom("Stage")
      .where("Stage.id", "=", id)
      .innerJoin("Project", "Project.id", "Stage.projectId")
      .leftJoin("StagePolicy", "StagePolicy.stageId", "Stage.id")
      .select([
        "Stage.id as id",
        "Stage.name as name",
        "Stage.sequenceOrder as sequenceOrder",
        "Stage.state as state",
        "Stage.validationCritical as validationCritical",
        "Stage.weightBps as weightBps",
        "StagePolicy.signers as signers",
        "StagePolicy.deadline as deadline",
        "Project.id as projectId",
        "Project.name as projectName"
      ])
      .executeTakeFirstOrThrow(),
    e
      .selectFrom("Evidence")
      .leftJoin("OnChainEvent", (join) =>
        join.on("OnChainEvent.id", "=", anclajeDeLaEvidencia(sql.ref("Evidence.id")))
      )
      .select([
        "Evidence.id as id",
        "Evidence.originalFilename as originalFilename",
        "Evidence.category as category",
        "Evidence.authoritative as authoritative",
        "Evidence.mimeType as mimeType",
        "Evidence.sha256Hash as sha256Hash",
        "Evidence.uploadedAt as uploadedAt",
        "OnChainEvent.txid as txid"
      ])
      .where("Evidence.stageId", "=", id)
      .orderBy("Evidence.uploadedAt", "desc")
      .execute(),
    e
      .selectFrom(ultimoBundlePorStage)
      .leftJoin("OnChainEvent", (join) =>
        join
          .onRef("OnChainEvent.referenceId", "=", "EvidenceBundle.id")
          .on("OnChainEvent.eventType", "=", "EVIDENCE_ANCHOR")
      )
      .select(["EvidenceBundle.id as id", "OnChainEvent.txid as txid"])
      .where("EvidenceBundle.stageId", "=", id)
      .executeTakeFirst(),
    e
      .selectFrom("OnChainEvent")
      .select([
        "OnChainEvent.id as id",
        "OnChainEvent.toState as toState",
        "OnChainEvent.createdAt as createdAt",
        "OnChainEvent.txid as txid",
        // La nota vive en el audit de esa observación, que se escribe apenas después del evento.
        sql<string | null>`case when "OnChainEvent"."toState" = 'Observed' then (
            select json_extract("a"."metadataJson", '$.note') from "AuditLog" as "a"
            where "a"."entityId" = "OnChainEvent"."stageId"
              and json_extract("a"."metadataJson", '$.to') = 'Observed'
              and "a"."createdAt" >= "OnChainEvent"."createdAt"
            order by "a"."createdAt" asc, "a".rowid asc limit 1
          ) end`.as("note")
      ])
      .where("OnChainEvent.stageId", "=", id)
      .where("OnChainEvent.eventType", "=", "STAGE_TRANSITION")
      .orderBy("OnChainEvent.eventIndex", "asc")
      // Una transición siempre dice a qué estado va.
      .$narrowType<{ toState: StageState }>()
      .execute()
  ]);

  return { ...suya, evidence, bundle: bundle ?? null, history };
}

export function certificados(
  e: Ejecutor,
  filtro: { certifierId: string; limit: number; cursor: string | undefined }
) {
  let query = e
    .selectFrom("Stage")
    .innerJoin("Project", "Project.id", "Stage.projectId")
    .leftJoin(ultimoBundlePorStage, "EvidenceBundle.stageId", "Stage.id")
    .leftJoin("OnChainEvent", (join) =>
      join
        .onRef("OnChainEvent.stageId", "=", "Stage.id")
        .on("OnChainEvent.eventType", "=", "STAGE_TRANSITION")
        .on("OnChainEvent.toState", "=", "Completed")
    )
    .select([
      "Stage.id as stageId",
      "Stage.name as stageName",
      "Stage.certifiedAt as certifiedAt",
      "Project.name as projectName",
      "EvidenceBundle.commitmentHash as commitmentHash",
      "OnChainEvent.txid as txid",
      "OnChainEvent.status as anchorStatus"
    ])
    .where("Stage.state", "=", "Completed")
    .where("Stage.certifiedById", "=", filtro.certifierId)
    .orderBy("Stage.certifiedAt", "desc")
    .limit(filtro.limit);

  if (filtro.cursor) {
    query = query.where("Stage.certifiedAt", "<", new Date(filtro.cursor));
  }

  return query.execute();
}

/** El `UPDATE` que va justo antes en el lote cambió una fila. */
export const laAnteriorCambio = () => sql<SqlBool>`changes() = 1`;

/** La membresía del certifier que aceptó: entra solo si entró el audit de su aceptación. */
export const sumarComoVerifier = (
  e: Ejecutor,
  alta: { invitacionId: string; auditId: string; createdAt: Date }
) =>
  e
    .insertInto("ProjectMember")
    .columns(["id", "userId", "projectId", "membershipRole", "createdAt"])
    .expression(
      e
        .selectFrom("CertifierInvitation")
        .select((eb) => [
          eb.val(createId()).as("id"),
          "certifierId",
          "projectId",
          eb.val("verifier").as("membershipRole"),
          eb.val(alta.createdAt).as("createdAt")
        ])
        .where("id", "=", alta.invitacionId)
        .where((eb) =>
          eb.exists(e.selectFrom("AuditLog").select("id").where("id", "=", alta.auditId))
        )
    )
    .onConflict((oc) => oc.doNothing());
