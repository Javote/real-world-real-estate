import {
  certifierAssignmentSchema,
  certifierCertificateSchema,
  certifierInvitationSchema,
  certifierKpisSchema,
  certifierStageViewSchema,
  cuidParamSchema,
  cursorPaginationSchema,
  MAQUINA_INVITACION,
  observeStageSchema,
  onChainEventSchema,
  paginatedResponseSchema,
  type StageState,
  stageSchema
} from "@plataforma/shared";
import { Router } from "express";
import { z } from "zod";
import { createId } from "../db/id.js";
import { anclajeDeLaEvidencia } from "../domain/anchoring.js";
import { listarInvitacionesACertificar } from "../domain/certifier-invitation.js";
import { politicaVisible } from "../domain/politica-visible.js";
import { reconciliarParaLectura } from "../domain/reconcile.js";
import { transitionStage, ultimoBundlePorStage } from "../domain/stage-transition.js";
import { db, enLote } from "../lib/db.js";
import { type SqlBool, sql } from "../lib/kysely.js";
import { conUsuario, delegarAOrpc, OpenAPIHandler, ORPCError, orpc, os } from "../lib/orpc.js";
import { authenticate, authorize } from "../middlewares/auth.js";
import { paramValidator } from "../middlewares/validate-params.js";
import { auditDonde } from "../platform/audit.js";
import { transicionar } from "../platform/transicion.js";
import { proyectosDe } from "./_shared.js";

const PREFIJO_ABSOLUTO = "/api/v1/certifier";

const router = Router();

router.param("id", paramValidator(cuidParamSchema));

router.use(authenticate);

const kpisProcedure = orpc
  .route({ method: "GET", path: "/kpis" })
  .output(certifierKpisSchema)
  .handler(async ({ context }) => {
    const stages = await db
      .selectFrom("Stage")
      .select("state")
      .where("projectId", "in", proyectosDe(context.user))
      .execute();

    return {
      assigned: stages.filter((s) => s.state === "InProgress").length,
      certified: stages.filter((s) => s.state === "Completed").length,
      observed: stages.filter((s) => s.state === "Observed").length,
      totalStages: stages.length
    };
  });
const kpisHandler = new OpenAPIHandler({ kpisProcedure });

router.get(
  "/kpis",
  authorize({
    roles: ["admin", "verifier"],
    acceso: { scopeEnQuery: "projectScope(cualquier membresía)" }
  }),
  delegarAOrpc(kpisHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const assignmentsProcedure = orpc
  .route({ method: "GET", path: "/assignments" })
  .output(z.array(certifierAssignmentSchema))
  .handler(({ context }) =>
    db
      .selectFrom("Stage")
      .innerJoin("Project", "Project.id", "Stage.projectId")
      .select([
        "Stage.id as stageId",
        "Stage.name as stageName",
        "Stage.sequenceOrder as sequenceOrder",
        "Project.name as projectName"
      ])
      .where("Stage.projectId", "in", proyectosDe(context.user))
      .where("Stage.state", "in", ["InProgress", "Observed"])
      .orderBy("Stage.sequenceOrder", "asc")
      .execute()
  );
const assignmentsHandler = new OpenAPIHandler({ assignmentsProcedure });

router.get(
  "/assignments",
  authorize({
    roles: ["admin", "verifier"],
    acceso: { scopeEnQuery: "projectScope(cualquier membresía)" }
  }),
  delegarAOrpc(assignmentsHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const stageViewProcedure = os
  .route({ method: "GET", path: "/stages/{id}" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(certifierStageViewSchema)
  .handler(async ({ input }) => {
    const laEtapa = db.selectFrom("Stage").where("Stage.id", "=", input.id);
    await reconciliarParaLectura({ projectIds: laEtapa.select("Stage.projectId") });

    const [stage, evidence, bundle, history] = await Promise.all([
      laEtapa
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
      db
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
        .where("Evidence.stageId", "=", input.id)
        .orderBy("Evidence.uploadedAt", "desc")
        .execute(),
      db
        .selectFrom(ultimoBundlePorStage)
        .leftJoin("OnChainEvent", (join) =>
          join
            .onRef("OnChainEvent.referenceId", "=", "EvidenceBundle.id")
            .on("OnChainEvent.eventType", "=", "EVIDENCE_ANCHOR")
        )
        .select(["EvidenceBundle.id as id", "OnChainEvent.txid as txid"])
        .where("EvidenceBundle.stageId", "=", input.id)
        .executeTakeFirst(),
      db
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
        .where("OnChainEvent.stageId", "=", input.id)
        .where("OnChainEvent.eventType", "=", "STAGE_TRANSITION")
        .orderBy("OnChainEvent.eventIndex", "asc")
        // Una transición siempre dice a qué estado va.
        .$narrowType<{ toState: StageState }>()
        .execute()
    ]);

    const { signers, deadline, ...etapa } = stage;
    return {
      ...etapa,
      policy: politicaVisible({ signers, deadline }),
      evidence,
      bundle: bundle ?? null,
      history
    };
  });
const stageViewHandler = new OpenAPIHandler({ stageViewProcedure });

router.get(
  "/stages/:id",
  authorize({
    roles: ["admin", "verifier"],
    acceso: { proyecto: { via: "Stage", param: "id" }, membresias: ["verifier"] }
  }),
  delegarAOrpc(stageViewHandler, PREFIJO_ABSOLUTO)
);

function lanzarFalloDeTransicion(
  resultado: Extract<Awaited<ReturnType<typeof transitionStage>>, { ok: false }>
): never {
  if (resultado.status === 404) throw new ORPCError("NOT_FOUND", { message: "Stage not found" });
  // Con su código: la pantalla le dice al certifier que reintente, no que algo está mal.
  if (resultado.code === "STAGE_THREAD_BEHIND") {
    throw new ORPCError("STAGE_THREAD_BEHIND", {
      status: 409,
      message: "The on-chain thread is behind the registry; retry in a moment"
    });
  }
  if (resultado.code === "STAGE_POLICY_DEADLINE_NOT_REACHED") {
    throw new ORPCError("STAGE_POLICY_DEADLINE_NOT_REACHED", {
      status: 409,
      message: "The stage policy needs other signers until its deadline"
    });
  }
  throw new ORPCError("CONFLICT", { message: resultado.code, data: resultado });
}

const certifyProcedure = orpc
  .route({ method: "POST", path: "/stages/{id}/certify", successStatus: 201 })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(stageSchema.extend({ anchor: onChainEventSchema }))
  .handler(async ({ input, context }) => {
    const resultado = await transitionStage({
      stageId: input.id,
      to: "Completed",
      actorUserId: context.user.id,
      auditAction: "CERTIFY_STAGE"
    });

    if (!resultado.ok) lanzarFalloDeTransicion(resultado);

    return { ...resultado.stage, anchor: resultado.anchor };
  });
const certifyHandler = new OpenAPIHandler({ certifyProcedure });

router.post(
  "/stages/:id/certify",
  authorize({
    roles: ["admin", "verifier"],
    acceso: { proyecto: { via: "Stage", param: "id" }, membresias: ["verifier"] }
  }),
  delegarAOrpc(certifyHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const observeProcedure = orpc
  .route({ method: "POST", path: "/stages/{id}/observe", successStatus: 201 })
  .input(observeStageSchema.extend({ id: cuidParamSchema }))
  .output(stageSchema.extend({ anchor: onChainEventSchema }))
  .handler(async ({ input, context }) => {
    const resultado = await transitionStage({
      stageId: input.id,
      to: "Observed",
      actorUserId: context.user.id,
      note: input.note,
      auditAction: "OBSERVE_STAGE"
    });

    if (!resultado.ok) lanzarFalloDeTransicion(resultado);

    return { ...resultado.stage, anchor: resultado.anchor };
  });
const observeHandler = new OpenAPIHandler({ observeProcedure });

router.post(
  "/stages/:id/observe",
  authorize({
    roles: ["admin", "verifier"],
    acceso: { proyecto: { via: "Stage", param: "id" }, membresias: ["verifier"] }
  }),
  delegarAOrpc(observeHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const certificatesProcedure = orpc
  .route({ method: "GET", path: "/certificates" })
  .input(cursorPaginationSchema)
  .output(paginatedResponseSchema(certifierCertificateSchema))
  .handler(async ({ input, context }) => {
    await reconciliarParaLectura({ projectIds: proyectosDe(context.user) });

    let query = db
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
      .where("Stage.certifiedById", "=", context.user.id)
      .orderBy("Stage.certifiedAt", "desc")
      .limit(input.limit);

    if (input.cursor) {
      query = query.where("Stage.certifiedAt", "<", new Date(input.cursor));
    }

    const filas = await query.execute();
    const ultima = filas.at(-1);

    return {
      items: filas,
      nextCursor: ultima?.certifiedAt ? new Date(ultima.certifiedAt).toISOString() : null
    };
  });
const certificatesHandler = new OpenAPIHandler({ certificatesProcedure });

router.get(
  "/certificates",
  authorize({
    roles: ["admin", "verifier"],
    acceso: { scopeEnQuery: "Stage.certifiedById = usuario" }
  }),
  delegarAOrpc(certificatesHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const myInvitationsProcedure = orpc
  .route({ method: "GET", path: "/invitations" })
  .output(z.array(certifierInvitationSchema))
  .handler(async ({ context }) =>
    listarInvitacionesACertificar({ certifierId: context.user.id, soloPendientes: true })
  );
const myInvitationsHandler = new OpenAPIHandler({ myInvitationsProcedure });

router.get(
  "/invitations",
  authorize({
    roles: ["admin", "verifier"],
    acceso: { scopeEnQuery: "CertifierInvitation.certifierId = usuario" }
  }),
  delegarAOrpc(myInvitationsHandler, PREFIJO_ABSOLUTO, conUsuario)
);

function responderInvitacion(respuesta: "accepted" | "declined") {
  return orpc
    .errors({ INVITATION_NOT_PENDING: { status: 409 } })
    .input(z.strictObject({ id: cuidParamSchema }))
    .output(certifierInvitationSchema)
    .handler(async ({ input, context, errors }) => {
      const ahora = new Date();

      // Un solo lote: el UPDATE reclama la invitación, el audit entra solo si la reclamó (`changes()` es
      // el de la sentencia anterior) y el miembro, solo si ese audit existe. Sin transacción interactiva
      // (SPEC-618): dos respuestas a la vez dan un ganador y un 409, nunca un `SQLITE_BUSY`.
      const auditId = createId();
      const [reclamada] = await enLote(
        transicionar(
          db,
          "CertifierInvitation",
          input.id,
          respuesta === "accepted" ? MAQUINA_INVITACION.aceptar : MAQUINA_INVITACION.rechazar,
          { respondedAt: ahora }
        ).returning("id"),
        auditDonde(
          db,
          {
            actorUserId: context.user.id,
            action:
              respuesta === "accepted"
                ? "ACCEPT_CERTIFIER_INVITATION"
                : "DECLINE_CERTIFIER_INVITATION",
            entityType: "CertifierInvitation",
            entityId: input.id,
            metadata: respuesta === "accepted" ? { membershipRole: "verifier" } : {}
          },
          () => sql<SqlBool>`changes() = 1`,
          auditId
        ),
        ...(respuesta === "accepted"
          ? [
              db
                .insertInto("ProjectMember")
                .columns(["id", "userId", "projectId", "membershipRole", "createdAt"])
                .expression(
                  db
                    .selectFrom("CertifierInvitation")
                    .select((eb) => [
                      eb.val(createId()).as("id"),
                      "certifierId",
                      "projectId",
                      eb.val("verifier").as("membershipRole"),
                      eb.val(ahora).as("createdAt")
                    ])
                    .where("id", "=", input.id)
                    .where((eb) =>
                      eb.exists(db.selectFrom("AuditLog").select("id").where("id", "=", auditId))
                    )
                )
                .onConflict((oc) => oc.doNothing())
            ]
          : [])
      );

      if (reclamada.length === 0) {
        const fila = await db
          .selectFrom("CertifierInvitation")
          .select("status")
          .where("id", "=", input.id)
          .executeTakeFirstOrThrow();
        throw errors.INVITATION_NOT_PENDING({ message: `Invitation already ${fila.status}` });
      }
      const [resultado] = await listarInvitacionesACertificar({ id: input.id });
      return resultado!;
    });
}

const acceptInvitationProcedure = responderInvitacion("accepted").route({
  method: "POST",
  path: "/invitations/{id}/accept"
});
const declineInvitationProcedure = responderInvitacion("declined").route({
  method: "POST",
  path: "/invitations/{id}/decline"
});
const acceptInvitationHandler = new OpenAPIHandler({ acceptInvitationProcedure });
const declineInvitationHandler = new OpenAPIHandler({ declineInvitationProcedure });

for (const [accion, handler] of [
  ["accept", acceptInvitationHandler],
  ["decline", declineInvitationHandler]
] as const) {
  router.post(
    `/invitations/:id/${accion}`,
    authorize({
      roles: ["admin", "verifier"],
      acceso: { dueño: { via: "CertifierInvitation", param: "id" } }
    }),
    delegarAOrpc(handler, PREFIJO_ABSOLUTO, conUsuario)
  );
}

export const certifierOrpcRouter = {
  kpisProcedure,
  assignmentsProcedure,
  stageViewProcedure,
  certifyProcedure,
  observeProcedure,
  certificatesProcedure,
  myInvitationsProcedure,
  acceptInvitationProcedure,
  declineInvitationProcedure
};

export default router;
