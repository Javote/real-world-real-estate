import type { InvitationStatus, UnitStatus } from "@plataforma/shared";
import {
  acceptInvitationResultSchema,
  auditLogEntrySchema,
  auditLogQuerySchema,
  avanceDeEtapas,
  cuidParamSchema,
  investorContractSchema,
  investorInvitationDetailSchema,
  investorUnitDetailSchema,
  investorUnitListItemSchema,
  MAQUINA_INVITACION,
  MAQUINA_UNIDAD,
  paginatedResponseSchema,
  projectListItemSchema,
  unitNewsEventSchema
} from "@plataforma/shared";
import { Router } from "express";
import { z } from "zod";
import { createId } from "../db/id.js";
import { anchorCommitmentEvent, commitmentOf } from "../domain/anchoring.js";
import { cronogramasDe } from "../domain/cronograma.js";
import { paginaDelHistorial } from "../domain/historial.js";
import { reconciliarParaLectura } from "../domain/reconcile.js";
import { ultimoBundlePorStage } from "../domain/stage-transition.js";
import { agrupar } from "../lib/arrays.js";
import { db, enLote } from "../lib/db.js";
import { sql } from "../lib/kysely.js";
import { conUsuario, delegarAOrpc, OpenAPIHandler, ORPCError, orpc, os } from "../lib/orpc.js";
import { authenticate, authorize } from "../middlewares/auth.js";
import { paramValidator } from "../middlewares/validate-params.js";
import { documentoDe } from "../modules/contratos/rules.js";
import { auditDonde } from "../platform/audit.js";
import { columnasDeProyecto } from "../platform/estado-del-proyecto.js";
import { transicionar } from "../platform/transicion.js";
import { writeAuditLog } from "../utils/audit.js";
import { conStages } from "./_shared.js";

const PREFIJO_ABSOLUTO = "/api/v1/investor";

const router = Router();

router.param("id", paramValidator(cuidParamSchema));
router.param("projectId", paramValidator(cuidParamSchema));
router.param("unitId", paramValidator(cuidParamSchema));

router.use(authenticate);

const favoritesProcedure = orpc
  .route({ method: "GET", path: "/favorites" })
  .output(z.array(projectListItemSchema))
  .handler(({ context }) => {
    const favoritos = db.selectFrom("Favorite").where("Favorite.userId", "=", context.user.id);
    return conStages(
      favoritos
        .innerJoin("Project", "Project.id", "Favorite.projectId")
        .select(columnasDeProyecto())
        .orderBy("Favorite.createdAt", "desc"),
      favoritos.select("Favorite.projectId")
    );
  });
const favoritesHandler = new OpenAPIHandler({ favoritesProcedure });

router.get(
  "/favorites",
  authorize({ roles: ["admin", "buyer"], acceso: { scopeEnQuery: "Favorite.userId = usuario" } }),
  delegarAOrpc(favoritesHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const addFavoriteProcedure = orpc
  .route({ method: "POST", path: "/favorites/{projectId}", successStatus: 204 })
  .input(z.strictObject({ projectId: cuidParamSchema }))
  .output(z.void())
  .handler(async ({ input, context }) => {
    const proyecto = await db
      .selectFrom("Project")
      .select("id")
      .where("id", "=", input.projectId)
      .executeTakeFirst();

    if (!proyecto) throw new ORPCError("NOT_FOUND", { message: "Project not found" });

    await db
      .insertInto("Favorite")
      .values({ userId: context.user.id, projectId: proyecto.id, createdAt: new Date() })
      .onConflict((oc) => oc.columns(["userId", "projectId"]).doNothing())
      .execute();
  });
const addFavoriteHandler = new OpenAPIHandler({ addFavoriteProcedure });

router.post(
  "/favorites/:projectId",
  authorize({ roles: ["admin", "buyer"], acceso: "soloRol" }),
  delegarAOrpc(addFavoriteHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const removeFavoriteProcedure = orpc
  .route({ method: "DELETE", path: "/favorites/{projectId}", successStatus: 204 })
  .input(z.strictObject({ projectId: cuidParamSchema }))
  .output(z.void())
  .handler(async ({ input, context }) => {
    await db
      .deleteFrom("Favorite")
      .where("userId", "=", context.user.id)
      .where("projectId", "=", input.projectId)
      .execute();
  });
const removeFavoriteHandler = new OpenAPIHandler({ removeFavoriteProcedure });

router.delete(
  "/favorites/:projectId",
  authorize({ roles: ["admin", "buyer"], acceso: { scopeEnQuery: "Favorite.userId = usuario" } }),
  delegarAOrpc(removeFavoriteHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const unitsProcedure = orpc
  .route({ method: "GET", path: "/units" })
  .output(z.array(investorUnitListItemSchema))
  .handler(async ({ context }) => {
    const mias = db.selectFrom("Unit").where("Unit.investorId", "=", context.user.id);
    const [unidades, stages] = await Promise.all([
      mias
        .innerJoin("Project", "Project.id", "Unit.projectId")
        .select([
          "Unit.id as id",
          "Unit.unitReference as unitReference",
          "Unit.status as status",
          "Unit.sizeM2 as sizeM2",
          "Unit.priceMinorUnits as priceMinorUnits",
          "Unit.currency as currency",
          "Project.id as projectId",
          "Project.name as projectName",
          "Project.city as city",
          "Project.coverUpdatedAt as coverUpdatedAt"
        ])
        .execute(),
      db
        .selectFrom("Stage")
        .select(["projectId", "state", "weightBps"])
        .where("projectId", "in", mias.select("Unit.projectId"))
        .execute()
    ]);
    const stagesDe = agrupar(stages, (s) => s.projectId);

    return unidades.map((u) => ({
      ...u,
      status: u.status as UnitStatus,
      progress: avanceDeEtapas(stagesDe.get(u.projectId) ?? [])
    }));
  });
const unitsHandler = new OpenAPIHandler({ unitsProcedure });

router.get(
  "/units",
  authorize({ roles: ["admin", "buyer"], acceso: { scopeEnQuery: "Unit.investorId = usuario" } }),
  delegarAOrpc(unitsHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const unitDetailProcedure = os
  .route({ method: "GET", path: "/units/{id}" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(investorUnitDetailSchema)
  .handler(async ({ input }) => {
    const laUnidad = db.selectFrom("Unit").where("Unit.id", "=", input.id);
    const [unidad, stages] = await Promise.all([
      laUnidad
        .innerJoin("Project", "Project.id", "Unit.projectId")
        .select([
          "Unit.id as id",
          "Unit.unitReference as unitReference",
          "Unit.status as status",
          "Unit.sizeM2 as sizeM2",
          "Unit.floor as floor",
          "Unit.priceMinorUnits as priceMinorUnits",
          "Unit.currency as currency",
          "Unit.investorId as investorId",
          "Project.id as projectId",
          "Project.name as projectName",
          "Project.city as city",
          "Project.country as country"
        ])
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("Stage")
        .leftJoin(ultimoBundlePorStage, "EvidenceBundle.stageId", "Stage.id")
        // El anclaje del paquete de evidencia, no el de la etapa: M2-D4 P9 marca anclada la etapa cuya
        // evidencia tiene TXID, y su chip abre ese paquete. Que esté terminada lo dice el timeline.
        .leftJoin("OnChainEvent", (join) =>
          join
            .onRef("OnChainEvent.referenceId", "=", "EvidenceBundle.id")
            .on("OnChainEvent.eventType", "=", "EVIDENCE_ANCHOR")
        )
        .select([
          "Stage.id as stageId",
          "Stage.name as name",
          "Stage.sequenceOrder as sequenceOrder",
          "Stage.state as state",
          "Stage.weightBps as weightBps",
          "EvidenceBundle.id as bundleId",
          "OnChainEvent.txid as txid"
        ])
        .where("Stage.projectId", "in", laUnidad.select("Unit.projectId"))
        .orderBy("Stage.sequenceOrder", "asc")
        .execute()
    ]);

    return { ...unidad, status: unidad.status as UnitStatus, stages };
  });
const unitDetailHandler = new OpenAPIHandler({ unitDetailProcedure });

router.get(
  "/units/:id",
  authorize({ roles: ["admin", "buyer"], acceso: { dueño: { via: "Unit", param: "id" } } }),
  delegarAOrpc(unitDetailHandler, PREFIJO_ABSOLUTO)
);

const unitNewsProcedure = os
  .route({ method: "GET", path: "/units/{id}/news" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.array(unitNewsEventSchema))
  .handler(async ({ input }) => {
    const suProyecto = db.selectFrom("Unit").select("Unit.projectId").where("id", "=", input.id);

    await reconciliarParaLectura({ projectIds: suProyecto });

    // El contrato de otra unidad lo ven solo sus partes (SPEC-902, decisión 16).
    return db
      .selectFrom("OnChainEvent")
      .leftJoin("Stage", "Stage.id", "OnChainEvent.stageId")
      .select([
        "OnChainEvent.id as id",
        "OnChainEvent.eventType as eventType",
        "OnChainEvent.toState as toState",
        "OnChainEvent.txid as txid",
        "OnChainEvent.status as status",
        "OnChainEvent.createdAt as createdAt",
        "Stage.name as stageName"
      ])
      .where("OnChainEvent.projectId", "in", suProyecto)
      .where((eb) =>
        eb.or([
          eb("OnChainEvent.eventType", "!=", "CONTRACT_DOCUMENT"),
          eb("OnChainEvent.referenceId", "in", (s) =>
            s.selectFrom("Contract").select("Contract.id").where("Contract.unitId", "=", input.id)
          )
        ])
      )
      .orderBy("OnChainEvent.createdAt", "desc")
      .limit(50)
      .execute();
  });
const unitNewsHandler = new OpenAPIHandler({ unitNewsProcedure });

router.get(
  "/units/:id/news",
  authorize({ roles: ["admin", "buyer"], acceso: { dueño: { via: "Unit", param: "id" } } }),
  delegarAOrpc(unitNewsHandler, PREFIJO_ABSOLUTO)
);

const invitationDetailProcedure = os
  .route({ method: "GET", path: "/invitations/{id}" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(investorInvitationDetailSchema)
  .handler(async ({ input }) => {
    const invitacion = await db
      .selectFrom("Invitation")
      .innerJoin("Unit", "Unit.id", "Invitation.unitId")
      .innerJoin("Project", "Project.id", "Invitation.projectId")
      .select([
        "Invitation.id as id",
        "Invitation.investorEmail as investorEmail",
        "Invitation.amountMinorUnits as amountMinorUnits",
        "Invitation.currency as currency",
        "Invitation.status as status",
        "Invitation.createdAt as createdAt",
        "Unit.unitReference as unitReference",
        "Project.name as projectName"
      ])
      .where("Invitation.id", "=", input.id)
      .executeTakeFirstOrThrow();

    return { ...invitacion, status: invitacion.status as InvitationStatus };
  });
const invitationDetailHandler = new OpenAPIHandler({ invitationDetailProcedure });

router.get(
  "/invitations/:id",
  authorize({ roles: ["admin", "buyer"], acceso: { dueño: { via: "Invitation", param: "id" } } }),
  delegarAOrpc(invitationDetailHandler, PREFIJO_ABSOLUTO)
);

const acceptInvitationProcedure = orpc
  .errors({
    INVITATION_NOT_PENDING: { status: 409 },
    UNIT_NOT_AVAILABLE: { status: 409 }
  })
  .route({ method: "POST", path: "/invitations/{id}/accept", successStatus: 201 })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(acceptInvitationResultSchema)
  .handler(async ({ input, context, errors }) => {
    const ahora = new Date();

    // Un solo lote (SPEC-618): el UPDATE reclama la invitación solo si la unidad sigue disponible; el
    // contrato entra solo si lo reclamó (`changes()` es el de la sentencia anterior), y la venta de la
    // unidad, la membresía y el dossier, solo si ese contrato existe. Dos aceptaciones a la vez dan un
    // ganador.
    const contratoId = createId();
    const [[invitacion], contratos] = await enLote(
      transicionar(db, "Invitation", input.id, MAQUINA_INVITACION.aceptar, { respondedAt: ahora })
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom("Unit")
                .select("Unit.id")
                .whereRef("Unit.id", "=", "Invitation.unitId")
                .where("Unit.status", "=", "sold")
            )
          )
        )
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom("Contract")
                .select("Contract.id")
                .whereRef("Contract.unitId", "=", "Invitation.unitId")
            )
          )
        )
        .returningAll(),
      db
        .insertInto("Contract")
        .columns([
          "id",
          "unitId",
          "investorId",
          "totalMinorUnits",
          "currency",
          "signedAt",
          "createdAt"
        ])
        .expression(
          db
            .selectFrom("Invitation")
            .select((eb) => [
              eb.val(contratoId).as("id"),
              "unitId",
              eb.val(context.user.id).as("investorId"),
              "amountMinorUnits",
              "currency",
              eb.val(ahora).as("signedAt"),
              eb.val(ahora).as("createdAt")
            ])
            .where("id", "=", input.id)
            .where(sql<number>`changes()`, "=", 1)
        )
        .returningAll(),
      db
        .updateTable("Unit")
        .set({ status: MAQUINA_UNIDAD.vender.hacia, investorId: context.user.id, updatedAt: ahora })
        .where("id", "=", (eb) =>
          eb.selectFrom("Contract").select("Contract.unitId").where("Contract.id", "=", contratoId)
        )
        .where("status", "in", [...MAQUINA_UNIDAD.vender.desde]),
      db
        .insertInto("ProjectMember")
        .columns(["id", "userId", "projectId", "membershipRole", "createdAt"])
        .expression(
          db
            .selectFrom("Invitation")
            .select((eb) => [
              eb.val(createId()).as("id"),
              eb.val(context.user.id).as("userId"),
              "projectId",
              eb.val("buyer").as("membershipRole"),
              eb.val(ahora).as("createdAt")
            ])
            .where("id", "=", input.id)
            .where((eb) =>
              eb.exists(
                eb
                  .selectFrom("Contract")
                  .select("Contract.id")
                  .where("Contract.id", "=", contratoId)
              )
            )
        )
        .onConflict((oc) => oc.doNothing()),
      // El dossier nace con la venta (SPEC-615 decisión 2): las lecturas lo calculan y no escriben.
      // `masterHash` vacío hasta que el notary decida: es el hash que firmó o que rechazó.
      db
        .insertInto("Dossier")
        .columns(["id", "unitId", "masterHash", "compiledAt", "status"])
        .expression(
          db
            .selectFrom("Contract")
            .select((eb) => [
              eb.val(createId()).as("id"),
              "unitId",
              eb.val("").as("masterHash"),
              eb.val(ahora).as("compiledAt"),
              eb.val("compiled").as("status")
            ])
            .where("Contract.id", "=", contratoId)
        )
        .onConflict((oc) => oc.column("unitId").doNothing())
    );

    if (!invitacion) {
      const fila = await db
        .selectFrom("Invitation")
        .select("status")
        .where("id", "=", input.id)
        .executeTakeFirstOrThrow();
      if (fila.status !== "pending") {
        throw errors.INVITATION_NOT_PENDING({ message: `Invitation already ${fila.status}` });
      }
      throw errors.UNIT_NOT_AVAILABLE({ message: "Unit is no longer available" });
    }
    // Con la invitación reclamada, el contrato entró en el mismo lote.
    const contrato = contratos[0]!;

    const anchor = await anchorCommitmentEvent({
      projectId: invitacion.projectId,
      eventType: "INVITATION_ACCEPTED",
      commitment: commitmentOf({
        invitationId: invitacion.id,
        unitId: invitacion.unitId,
        acceptedAt: ahora.toISOString()
      }),
      reference: invitacion.id
    });

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "ACCEPT_INVITATION",
      entityType: "Invitation",
      entityId: invitacion.id,
      metadata: { txid: anchor.txid, membershipRole: "buyer" }
    });

    return { contract: contrato, anchor };
  });
const acceptInvitationHandler = new OpenAPIHandler({ acceptInvitationProcedure });

router.post(
  "/invitations/:id/accept",
  authorize({ roles: ["admin", "buyer"], acceso: { dueño: { via: "Invitation", param: "id" } } }),
  delegarAOrpc(acceptInvitationHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const declineInvitationProcedure = orpc
  .route({ method: "POST", path: "/invitations/{id}/decline", successStatus: 204 })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.void())
  .handler(async ({ input, context }) => {
    const { unitId } = await db
      .selectFrom("Invitation")
      .select("unitId")
      .where("id", "=", input.id)
      .executeTakeFirstOrThrow();

    // Un solo lote (SPEC-618): rechazar es la transición `pending → declined`, y la unidad vuelve a
    // `available` solo si ese rechazo ganó, la unidad sigue `reserved`, nadie la compró y no le
    // queda otra invitación pendiente. Rechazar nunca deshace una venta.
    const ahora = new Date();
    const [[rechazada]] = await enLote(
      transicionar(db, "Invitation", input.id, MAQUINA_INVITACION.rechazar, {
        respondedAt: ahora
      }).returning("id"),
      transicionar(db, "Unit", unitId, MAQUINA_UNIDAD.liberar, { updatedAt: ahora })
        .where(sql<number>`changes()`, "=", 1)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb.selectFrom("Contract").select("Contract.id").where("Contract.unitId", "=", unitId)
            )
          )
        )
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom("Invitation")
                .select("Invitation.id")
                .where("Invitation.unitId", "=", unitId)
                .where("Invitation.status", "=", "pending")
            )
          )
        ),
      auditDonde(
        db,
        {
          actorUserId: context.user.id,
          action: "DECLINE_INVITATION",
          entityType: "Invitation",
          entityId: input.id
        },
        (eb) =>
          eb.exists(
            eb
              .selectFrom("Invitation")
              .select("Invitation.id")
              .where("Invitation.id", "=", input.id)
              .where("Invitation.status", "=", MAQUINA_INVITACION.rechazar.hacia)
              .where("Invitation.respondedAt", "=", ahora.getTime())
          )
      )
    );

    if (!rechazada) {
      const { status } = await db
        .selectFrom("Invitation")
        .select("status")
        .where("id", "=", input.id)
        .executeTakeFirstOrThrow();
      throw new ORPCError("CONFLICT", { message: `Invitation already ${status}` });
    }
  });
const declineInvitationHandler = new OpenAPIHandler({ declineInvitationProcedure });

router.post(
  "/invitations/:id/decline",
  authorize({ roles: ["admin", "buyer"], acceso: { dueño: { via: "Invitation", param: "id" } } }),
  delegarAOrpc(declineInvitationHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const contractProcedure = os
  .route({ method: "GET", path: "/contracts/{unitId}" })
  .input(z.strictObject({ unitId: cuidParamSchema }))
  .output(investorContractSchema)
  .handler(async ({ input }) => {
    const { projectId, sha256Hash, uploadedAt, confirmedAt, documentTxid, ...contrato } = await db
      .selectFrom("Contract")
      .innerJoin("Unit", "Unit.id", "Contract.unitId")
      .leftJoin("ContractDocument", (join) =>
        join
          .onRef("ContractDocument.contractId", "=", "Contract.id")
          .on("ContractDocument.replacedAt", "is", null)
      )
      .leftJoin("OnChainEvent", (join) =>
        join
          .onRef("OnChainEvent.referenceId", "=", "Contract.id")
          .on("OnChainEvent.eventType", "=", "CONTRACT_DOCUMENT")
      )
      .select([
        "Contract.id as id",
        "Contract.totalMinorUnits as totalMinorUnits",
        "Contract.currency as currency",
        "Contract.signedAt as signedAt",
        "Contract.investorId as investorId",
        "ContractDocument.sha256Hash as sha256Hash",
        "ContractDocument.uploadedAt as uploadedAt",
        "ContractDocument.confirmedAt as confirmedAt",
        "OnChainEvent.txid as documentTxid",
        "Unit.unitReference as unitReference",
        "Unit.projectId as projectId"
      ])
      .where("Contract.unitId", "=", input.unitId)
      .executeTakeFirstOrThrow();

    await reconciliarParaLectura({ projectId });
    const cronogramas = await cronogramasDe(projectId, [contrato]);

    return {
      ...contrato,
      document: documentoDe({ sha256Hash, uploadedAt, confirmedAt, documentTxid }),
      schedule: cronogramas.get(contrato.id)!
    };
  });
const contractHandler = new OpenAPIHandler({ contractProcedure });

router.get(
  "/contracts/:unitId",
  authorize({
    roles: ["admin", "buyer"],
    acceso: { dueño: { via: "ContractOfUnit", param: "unitId" } }
  }),
  delegarAOrpc(contractHandler, PREFIJO_ABSOLUTO)
);

// Solo lo que hizo esta persona (M2-D1 §4: "Investor sees own events"). El admin ve también los suyos.
const auditLogProcedure = orpc
  .route({ method: "GET", path: "/audit-log" })
  .input(auditLogQuerySchema)
  .output(paginatedResponseSchema(auditLogEntrySchema))
  .handler(({ input, context }) =>
    paginaDelHistorial(input, (eb) => eb("AuditLog.actorUserId", "=", context.user.id))
  );
const auditLogHandler = new OpenAPIHandler({ auditLogProcedure });

router.get(
  "/audit-log",
  authorize({
    roles: ["admin", "buyer"],
    acceso: { scopeEnQuery: "AuditLog.actorUserId = usuario" }
  }),
  delegarAOrpc(auditLogHandler, PREFIJO_ABSOLUTO, conUsuario)
);

export const investorOrpcRouter = {
  favoritesProcedure,
  addFavoriteProcedure,
  removeFavoriteProcedure,
  unitsProcedure,
  unitDetailProcedure,
  unitNewsProcedure,
  invitationDetailProcedure,
  acceptInvitationProcedure,
  declineInvitationProcedure,
  contractProcedure,
  auditLogProcedure
};

export default router;
