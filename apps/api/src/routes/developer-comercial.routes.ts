import {
  createInvitationSchema,
  createUnitSchema,
  cuidParamSchema,
  DOMINIO_UNIDAD,
  developerContractSchema,
  developerUnitDirectoryEntrySchema,
  type InvitationStatus,
  invitationSchema,
  MAQUINA_UNIDAD,
  montosPorEtapa,
  paymentAttestationSchema,
  paymentReleaseResultSchema,
  positiveIntParamSchema,
  RELEASE_EXCEEDS_CONTRACT,
  releasePaymentSchema,
  type UnitStatus,
  unitSchema,
  updateUnitSchema
} from "@plataforma/shared";
import { Router } from "express";
import { z } from "zod";
import { createId } from "../db/id.js";
import { anchorCommitmentEvent, commitmentOf, reanclarDe } from "../domain/anchoring.js";
import { notify } from "../domain/notify.js";
import { reconciliarParaLectura } from "../domain/reconcile.js";
import { porProyecto, porReferencia } from "../lib/arrays.js";
import { db, enLote } from "../lib/db.js";
import { sql } from "../lib/kysely.js";
import { conUsuario, delegarAOrpc, OpenAPIHandler, ORPCError, orpc, os } from "../lib/orpc.js";
import { authenticate, authorize } from "../middlewares/auth.js";
import { paramValidator } from "../middlewares/validate-params.js";
import * as encuestas from "../modules/encuestas/casos.js";
import { auditSiGano } from "../platform/audit.js";
import { idempotente } from "../platform/idempotencia.js";
import { correr } from "../platform/servicios/correr.js";
import { transicionar } from "../platform/transicion.js";
import { writeAuditLog } from "../utils/audit.js";
import { proyectosDe, relanzarRestriccionComoOrpc } from "./_shared.js";

const PREFIJO_ABSOLUTO = "/api/v1/developer";

const router = Router();

router.param("id", paramValidator(cuidParamSchema));
router.param("stageNum", paramValidator(positiveIntParamSchema));

router.use(authenticate);

const unitsOfProjectProcedure = os
  .route({ method: "GET", path: "/projects/{id}/units" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.array(unitSchema))
  .handler(async ({ input }) => {
    const unidades = await db
      .selectFrom("Unit")
      .selectAll()
      .where("projectId", "=", input.id)
      .execute();

    return unidades.sort(porReferencia).map((u) => ({ ...u, status: u.status as UnitStatus }));
  });
const unitsOfProjectHandler = new OpenAPIHandler({ unitsOfProjectProcedure });

router.get(
  "/projects/:id/units",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
  }),
  delegarAOrpc(unitsOfProjectHandler, PREFIJO_ABSOLUTO)
);

const createUnitProcedure = orpc
  .errors({
    RESOURCE_ALREADY_EXISTS: { status: 409, message: "Resource already exists" },
    RELATED_RESOURCE_NOT_FOUND: { status: 400, message: "A referenced resource does not exist" }
  })
  .route({ method: "POST", path: "/projects/{id}/units", successStatus: 201 })
  .input(createUnitSchema.extend({ id: cuidParamSchema }))
  .output(unitSchema)
  .handler(async ({ input, context, errors }) => {
    const ahora = new Date();
    const unidad = await db
      .insertInto("Unit")
      .values({
        id: createId(),
        projectId: input.id,
        unitReference: input.unitReference,
        status: DOMINIO_UNIDAD.inicial,
        floor: input.floor ?? null,
        sizeM2: input.sizeM2 ?? null,
        priceMinorUnits: input.priceMinorUnits ?? null,
        currency: input.currency ?? null,
        investorId: null,
        createdAt: ahora,
        updatedAt: ahora
      })
      .returningAll()
      .executeTakeFirstOrThrow()
      .catch((err) => relanzarRestriccionComoOrpc(err, errors));

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "CREATE_UNIT",
      entityType: "Unit",
      entityId: unidad.id
    });

    return { ...unidad, status: unidad.status as UnitStatus };
  });
const createUnitHandler = new OpenAPIHandler({ createUnitProcedure });

router.post(
  "/projects/:id/units",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
  }),
  idempotente,
  delegarAOrpc(createUnitHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const updateUnitProcedure = orpc
  .route({ method: "PATCH", path: "/units/{id}" })
  .input(updateUnitSchema.extend({ id: cuidParamSchema }))
  .output(unitSchema)
  .handler(async ({ input, context }) => {
    const { id, ...cambios } = input;

    const actualizada = await db
      .updateTable("Unit")
      .set({ ...cambios, updatedAt: new Date() })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "UPDATE_UNIT",
      entityType: "Unit",
      entityId: id
    });

    return { ...actualizada, status: actualizada.status as UnitStatus };
  });
const updateUnitHandler = new OpenAPIHandler({ updateUnitProcedure });

router.patch(
  "/units/:id",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { via: "Unit", param: "id" }, membresias: ["developer"] }
  }),
  delegarAOrpc(updateUnitHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const unitsProcedure = orpc
  .route({ method: "GET", path: "/units" })
  .output(z.array(developerUnitDirectoryEntrySchema))
  .handler(async ({ context }) => {
    const unidades = await db
      .selectFrom("Unit")
      .innerJoin("Project", "Project.id", "Unit.projectId")
      .select([
        "Unit.id as id",
        "Unit.unitReference as unitReference",
        "Unit.status as status",
        "Unit.priceMinorUnits as priceMinorUnits",
        "Unit.currency as currency",
        "Unit.investorId as investorId",
        "Project.id as projectId",
        "Project.name as projectName"
      ])
      .where("Unit.projectId", "in", proyectosDe(context.user, ["developer"]))
      .execute();

    // Dos pasadas estables: el orden por referencia sobrevive dentro de cada proyecto.
    return unidades
      .sort(porReferencia)
      .sort(porProyecto)
      .map((u) => ({ ...u, status: u.status as UnitStatus }));
  });
const unitsHandler = new OpenAPIHandler({ unitsProcedure });

router.get(
  "/units",
  authorize({ roles: ["admin", "developer"], acceso: { scopeEnQuery: "projectScope(developer)" } }),
  delegarAOrpc(unitsHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const createInvitationProcedure = orpc
  .errors({ UNIT_NOT_AVAILABLE: { status: 409 } })
  .route({ method: "POST", path: "/projects/{id}/invitations", successStatus: 201 })
  .input(createInvitationSchema.extend({ id: cuidParamSchema }))
  .output(invitationSchema)
  .handler(async ({ input, context, errors }) => {
    const unidad = await db
      .selectFrom("Unit")
      .selectAll()
      .where("id", "=", input.unitId)
      .where("projectId", "=", input.id)
      .executeTakeFirst();

    if (!unidad) throw new ORPCError("BAD_REQUEST", { message: "Unit does not belong to project" });

    // Un solo lote (SPEC-618): reclamar la unidad es la transición `available → reserved`, y la
    // invitación y su audit entran solo si ese reclamo ganó. Dos invitaciones a la vez dan un ganador.
    const ahora = new Date();
    const invitacionId = createId();
    const [, [invitacion]] = await enLote(
      transicionar(db, "Unit", unidad.id, MAQUINA_UNIDAD.reservar, { updatedAt: ahora }),
      db
        .insertInto("Invitation")
        .columns([
          "id",
          "projectId",
          "unitId",
          "investorEmail",
          "amountMinorUnits",
          "currency",
          "status",
          "createdById",
          "createdAt",
          "respondedAt"
        ])
        .expression(
          db
            .selectNoFrom((eb) => [
              eb.val(invitacionId).as("id"),
              eb.val(input.id).as("projectId"),
              eb.val(unidad.id).as("unitId"),
              eb.val(input.investorEmail).as("investorEmail"),
              eb.val(input.amountMinorUnits).as("amountMinorUnits"),
              eb.val(input.currency).as("currency"),
              eb.val("pending").as("status"),
              eb.val(context.user.id).as("createdById"),
              eb.val(ahora).as("createdAt"),
              eb.val(null).as("respondedAt")
            ])
            .where(sql<number>`changes()`, "=", 1)
        )
        .returningAll(),
      auditSiGano(db, {
        actorUserId: context.user.id,
        action: "CREATE_INVITATION",
        entityType: "Invitation",
        entityId: invitacionId
      })
    );

    if (!invitacion) {
      const { status } = await db
        .selectFrom("Unit")
        .select("status")
        .where("id", "=", unidad.id)
        .executeTakeFirstOrThrow();
      throw errors.UNIT_NOT_AVAILABLE({ message: `Unit is ${status}, not available` });
    }

    const invitado = await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", input.investorEmail)
      .executeTakeFirst();
    if (invitado) {
      await notify({
        userId: invitado.id,
        category: "stage",
        titleKey: "notifications.invitation.received",
        params: { invitationId: invitacion.id }
      });
    }

    return { ...invitacion, status: invitacion.status as InvitationStatus };
  });
const createInvitationHandler = new OpenAPIHandler({ createInvitationProcedure });

router.post(
  "/projects/:id/invitations",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
  }),
  idempotente,
  delegarAOrpc(createInvitationHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const contractsOfProjectProcedure = os
  .route({ method: "GET", path: "/projects/{id}/contracts" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.array(developerContractSchema))
  .handler(async ({ input }) => {
    await reconciliarParaLectura({ projectId: input.id });

    const contratos = await db
      .selectFrom("Contract")
      .innerJoin("Unit", "Unit.id", "Contract.unitId")
      .innerJoin("User", "User.id", "Contract.investorId")
      .select([
        "Contract.id as id",
        "Contract.totalMinorUnits as totalMinorUnits",
        "Contract.currency as currency",
        "Contract.signedAt as signedAt",
        "Unit.id as unitId",
        "Unit.unitReference as unitReference",
        "Unit.status as unitStatus",
        "User.fullName as investorName",
        "User.email as investorEmail"
      ])
      .where("Unit.projectId", "=", input.id)
      .execute();

    if (contratos.length === 0) return [];

    const [anclajes, etapas, liberaciones] = await Promise.all([
      db
        .selectFrom("Invitation")
        .innerJoin("OnChainEvent", (join) =>
          join
            .onRef("OnChainEvent.referenceId", "=", "Invitation.id")
            .on("OnChainEvent.eventType", "=", "INVITATION_ACCEPTED")
        )
        .select([
          "Invitation.unitId as unitId",
          "Invitation.investorEmail as investorEmail",
          "Invitation.respondedAt as respondedAt",
          "OnChainEvent.txid as txid",
          "OnChainEvent.commitment as commitment"
        ])
        .where("Invitation.unitId", "in", [...new Set(contratos.map((c) => c.unitId))])
        .where("Invitation.status", "=", "accepted")
        .execute(),
      db
        .selectFrom("Stage")
        .select(["sequenceOrder", "weightBps"])
        .where("projectId", "=", input.id)
        .orderBy("sequenceOrder", "asc")
        .execute(),
      db
        .selectFrom("PaymentAttestation")
        .leftJoin("OnChainEvent", (join) =>
          join
            .onRef("OnChainEvent.referenceId", "=", "PaymentAttestation.id")
            .on("OnChainEvent.eventType", "=", "PAYMENT_RELEASE")
        )
        .select([
          "PaymentAttestation.contractId as contractId",
          "PaymentAttestation.stageNumber as stageNumber",
          "PaymentAttestation.id as id",
          "PaymentAttestation.amountMinorUnits as amountMinorUnits",
          "PaymentAttestation.releasedAt as releasedAt",
          "OnChainEvent.commitment as commitment",
          "OnChainEvent.txid as txid",
          "OnChainEvent.status as anchorStatus"
        ])
        .where(
          "PaymentAttestation.contractId",
          "in",
          contratos.map((c) => c.id)
        )
        .execute()
    ]);

    const liberada = new Map(
      liberaciones.map(({ contractId, stageNumber, ...release }) => [
        `${contractId}/${stageNumber}`,
        release
      ])
    );
    const cronogramaDe = (contrato: { id: string; totalMinorUnits: number }) => {
      const montos = montosPorEtapa(
        contrato.totalMinorUnits,
        etapas.map((e) => e.weightBps)
      );
      return etapas.map(({ sequenceOrder }, i) => ({
        stageNumber: sequenceOrder,
        amountMinorUnits: montos[i]!,
        release: liberada.get(`${contrato.id}/${sequenceOrder}`) ?? null
      }));
    };

    return contratos.map(({ investorEmail, ...contrato }) => {
      const candidatos = anclajes.filter(
        (a) => a.unitId === contrato.unitId && a.investorEmail === investorEmail
      );

      const firmado = contrato.signedAt;
      const anclaje = candidatos.reduce<(typeof candidatos)[number] | null>((mejor, a) => {
        if (mejor === null) return a;
        if (firmado === null) return mejor;
        const distancia = (c: (typeof candidatos)[number]) => {
          const respondido = c.respondedAt;
          return respondido === null ? Number.POSITIVE_INFINITY : Math.abs(respondido - firmado);
        };
        return distancia(a) < distancia(mejor) ? a : mejor;
      }, null);

      return {
        ...contrato,
        unitStatus: contrato.unitStatus as UnitStatus,
        txid: anclaje?.txid ?? null,
        commitment: anclaje?.commitment ?? null,
        schedule: cronogramaDe(contrato)
      };
    });
  });
const contractsOfProjectHandler = new OpenAPIHandler({ contractsOfProjectProcedure });

router.get(
  "/projects/:id/contracts",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
  }),
  delegarAOrpc(contractsOfProjectHandler, PREFIJO_ABSOLUTO)
);

const releasePaymentProcedure = orpc
  .errors({
    STAGE_NOT_CERTIFIED: { status: 409 },
    [RELEASE_EXCEEDS_CONTRACT]: { status: 409 }
  })
  .route({
    method: "POST",
    path: "/contracts/{id}/releases/{stageNum}",
    outputStructure: "detailed"
  })
  .input(releasePaymentSchema.extend({ id: cuidParamSchema, stageNum: positiveIntParamSchema }))
  .output(
    z.union([
      z.strictObject({ status: z.literal(200), body: paymentAttestationSchema }),
      z.strictObject({ status: z.literal(201), body: paymentReleaseResultSchema })
    ])
  )
  .handler(async ({ input, context, errors }) => {
    const stageNumber = input.stageNum;

    const contrato = await db
      .selectFrom("Contract")
      .innerJoin("Unit", "Unit.id", "Contract.unitId")
      .select([
        "Contract.id as id",
        "Contract.unitId as unitId",
        "Contract.investorId as investorId",
        "Contract.currency as currency",
        "Contract.totalMinorUnits as totalMinorUnits",
        "Unit.projectId as projectId"
      ])
      .where("Contract.id", "=", input.id)
      .executeTakeFirstOrThrow();

    const stage = await db
      .selectFrom("Stage")
      .select(["id", "state"])
      .where("projectId", "=", contrato.projectId)
      .where("sequenceOrder", "=", stageNumber)
      .executeTakeFirst();

    if (!stage) throw new ORPCError("NOT_FOUND", { message: "Stage not found" });
    if (stage.state !== "Completed") {
      throw errors.STAGE_NOT_CERTIFIED({ message: "Stage is not certified yet" });
    }

    const ahora = new Date();

    const previaDe = () =>
      db
        .selectFrom("PaymentAttestation")
        .selectAll()
        .where("contractId", "=", contrato.id)
        .where("stageNumber", "=", stageNumber)
        .executeTakeFirst();

    // Una sola sentencia (SPEC-618): la regla de no pasarse del total va en el WHERE, así no hay
    // ventana entre sumar lo liberado y escribir. Si la etapa ya tenía su liberación, el UNIQUE
    // (contractId, stageNumber) la deja sin fila y se devuelve esa (200), aunque haya ganado otra a la vez.
    const liberar = () =>
      db
        .insertInto("PaymentAttestation")
        .columns([
          "id",
          "contractId",
          "stageNumber",
          "amountMinorUnits",
          "releasedById",
          "releasedAt"
        ])
        .expression(
          db
            .selectNoFrom((eb) => [
              eb.val(createId()).as("id"),
              eb.val(contrato.id).as("contractId"),
              eb.val(stageNumber).as("stageNumber"),
              eb.val(input.amountMinorUnits).as("amountMinorUnits"),
              eb.val(context.user.id).as("releasedById"),
              eb.val(ahora).as("releasedAt")
            ])
            .where(
              sql<number>`(select coalesce(sum(${sql.ref("amountMinorUnits")}), 0) from ${sql.table("PaymentAttestation")} where ${sql.ref("contractId")} = ${contrato.id}) + ${input.amountMinorUnits}`,
              "<=",
              contrato.totalMinorUnits
            )
        )
        .onConflict((oc) => oc.columns(["contractId", "stageNumber"]).doNothing())
        .returningAll()
        .executeTakeFirst();

    const release = await liberar();
    if (!release) {
      const previa = await previaDe();
      if (previa) {
        // Liberar de nuevo reancla la liberación cuyo anclaje quedó sin salir (H10).
        await reanclarDe("PAYMENT_RELEASE", previa.id);
        return { status: 200 as const, body: previa };
      }
      throw errors[RELEASE_EXCEEDS_CONTRACT]({
        message: "Release would exceed the contract total"
      });
    }

    const anchor = await anchorCommitmentEvent({
      projectId: contrato.projectId,
      eventType: "PAYMENT_RELEASE",
      commitment: commitmentOf({
        contractId: contrato.id,
        stageNumber,
        amountMinorUnits: input.amountMinorUnits,
        releasedAt: ahora.toISOString()
      }),
      reference: release.id,
      stageId: stage.id
    });

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "RELEASE_PAYMENT",
      entityType: "PaymentAttestation",
      entityId: release.id,
      metadata: { stageNumber, txid: anchor.txid }
    });

    await correr(
      encuestas.enviarPorPrimeraLiberacion({
        investorId: contrato.investorId,
        projectId: contrato.projectId,
        unitId: contrato.unitId
      })
    );

    return { status: 201 as const, body: { ...release, anchor } };
  });
const releasePaymentHandler = new OpenAPIHandler({ releasePaymentProcedure });

router.post(
  "/contracts/:id/releases/:stageNum",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { via: "Contract", param: "id" }, membresias: ["developer"] }
  }),
  delegarAOrpc(releasePaymentHandler, PREFIJO_ABSOLUTO, conUsuario)
);

export const developerComercialOrpcRouter = {
  unitsOfProjectProcedure,
  createUnitProcedure,
  updateUnitProcedure,
  unitsProcedure,
  createInvitationProcedure,
  contractsOfProjectProcedure,
  releasePaymentProcedure
};

export default router;
