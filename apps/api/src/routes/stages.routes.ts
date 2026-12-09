import {
  cuidParamSchema,
  evidenceSchema,
  onChainEventSchema,
  projectSchema,
  stageSchema,
  stageTransitionSchema,
  updateStageSchema
} from "@plataforma/shared";
import { Router } from "express";
import { z } from "zod";
import type { UserRole } from "../db/types.js";
import { cabezaDelHilo, transitionStage } from "../domain/stage-transition.js";
import { db, enLote } from "../lib/db.js";
import { conUsuario, delegarAOrpc, OpenAPIHandler, ORPCError, os } from "../lib/orpc.js";
import { ANY_MEMBERSHIP, authenticate, authorize, CUALQUIER_ROL } from "../middlewares/auth.js";
import { paramValidator } from "../middlewares/validate-params.js";
import { auditSiGano } from "../platform/audit.js";
import { columnasDeProyecto } from "../platform/estado-del-proyecto.js";
import { EVIDENCE_SAFE_COLUMNS } from "./_shared.js";

const stageDetailSchema = stageSchema.extend({
  evidences: z.array(evidenceSchema),
  project: projectSchema,
  hasOnChainThread: z.boolean()
});

const PREFIJO_ABSOLUTO = "/api/v1/stages";

export type StagesContext = { user: { id: string; email: string; role: UserRole } };
const orpc = os.$context<StagesContext>();

const router = Router();

router.param("id", paramValidator(cuidParamSchema));

router.use(authenticate);

const stageDetailProcedure = os
  .route({ method: "GET", path: "/{id}" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(stageDetailSchema)
  .handler(async ({ input }) => {
    const [stage, evidences, project, hilo] = await Promise.all([
      db.selectFrom("Stage").selectAll().where("id", "=", input.id).executeTakeFirstOrThrow(),
      db
        .selectFrom("Evidence")
        .select(EVIDENCE_SAFE_COLUMNS)
        .where("stageId", "=", input.id)
        .execute(),
      db
        .selectFrom("Project")
        .innerJoin("Stage", "Stage.projectId", "Project.id")
        .select(columnasDeProyecto())
        .where("Stage.id", "=", input.id)
        .executeTakeFirst(),
      cabezaDelHilo(input.id)
    ]);

    return stageDetailSchema.parse({
      ...stage,
      evidences,
      project,
      hasOnChainThread: hilo !== null
    });
  });
const stageDetailHandler = new OpenAPIHandler({ stageDetailProcedure });

router.get(
  "/:id",
  authorize({
    roles: CUALQUIER_ROL,
    acceso: { proyecto: { via: "Stage", param: "id" }, membresias: ANY_MEMBERSHIP }
  }),
  delegarAOrpc(stageDetailHandler, PREFIJO_ABSOLUTO)
);

const updateStageProcedure = orpc
  .errors({
    STAGE_IDENTITY_IMMUTABLE: { status: 409, message: "Stage identity is immutable once anchored" }
  })
  .route({ method: "PATCH", path: "/{id}" })
  .input(updateStageSchema.extend({ id: cuidParamSchema }))
  .output(stageSchema)
  .handler(async ({ input, context, errors }) => {
    const { id, ...body } = input;

    const tocaIdentidad = body.sequenceOrder !== undefined || body.validationCritical !== undefined;

    // La identidad se congela con el primer evento del hilo que no falló, no con el primer TXID: un
    // mint en vuelo, o uno que salió sin que se escribiera, ya fijó la identidad en la cadena. La
    // guarda va en el `WHERE` para que un mint que arranca en el medio también la frene (H8).
    const [[stage]] = await enLote(
      db
        .updateTable("Stage")
        .set({ ...body, updatedAt: new Date() })
        .where("id", "=", id)
        .where((eb) =>
          tocaIdentidad
            ? eb.not(
                eb.exists(
                  eb
                    .selectFrom("OnChainEvent")
                    .select("OnChainEvent.id")
                    .where("OnChainEvent.stageId", "=", id)
                    .where("OnChainEvent.eventType", "in", ["STAGE_CREATED", "STAGE_TRANSITION"])
                    .where((e) =>
                      e.or([
                        e("OnChainEvent.status", "!=", "Failed"),
                        e("OnChainEvent.outputRef", "is not", null)
                      ])
                    )
                )
              )
            : eb.lit(true)
        )
        .returningAll(),
      auditSiGano(db, {
        actorUserId: context.user.id,
        action: "UPDATE_STAGE",
        entityType: "Stage",
        entityId: id
      })
    );

    if (!stage) {
      throw errors.STAGE_IDENTITY_IMMUTABLE({
        message: "Stage identity is immutable once anchored"
      });
    }

    return stageSchema.parse(stage);
  });
const updateStageHandler = new OpenAPIHandler({ updateStageProcedure });

router.patch(
  "/:id",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { via: "Stage", param: "id" }, membresias: ["developer"] }
  }),
  delegarAOrpc(updateStageHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const transitionStageProcedure = orpc
  .errors({
    STAGE_TRANSITION_FORBIDDEN: {
      status: 403,
      message: "Only a certifier can move a stage to Completed or Observed"
    },
    STAGE_TRANSITION_INVALID: { status: 409, message: "Invalid stage transition" },
    STAGE_EVIDENCE_REQUIRED: {
      status: 409,
      message: "A validation-critical stage cannot be completed without evidence"
    },
    STAGE_EVIDENCE_UNATTRIBUTED: {
      status: 409,
      message: "A validation-critical stage cannot be completed without evidence"
    },
    STAGE_THREAD_BEHIND: {
      status: 409,
      message: "The on-chain thread is behind the registry; retry in a moment"
    },
    STAGE_POLICY_DEADLINE_NOT_REACHED: {
      status: 409,
      message: "The stage policy needs other signers until its deadline"
    }
  })
  .route({ method: "PATCH", path: "/{id}/state" })
  .input(stageTransitionSchema.extend({ id: cuidParamSchema }))
  .output(stageSchema.extend({ anchor: onChainEventSchema }))
  .handler(async ({ input, context, errors }) => {
    if (context.user.role !== "admin" && input.state !== "InProgress") {
      throw errors.STAGE_TRANSITION_FORBIDDEN({
        message: "Only a certifier can move a stage to Completed or Observed"
      });
    }

    const resultado = await transitionStage({
      stageId: input.id,
      to: input.state,
      actorUserId: context.user.id
    });

    if (!resultado.ok) {
      if (resultado.status === 404)
        throw new ORPCError("NOT_FOUND", { message: "Stage not found" });
      if (resultado.code === "STAGE_TRANSITION_INVALID") {
        throw errors.STAGE_TRANSITION_INVALID({
          message: `Invalid stage transition: ${resultado.from} → ${resultado.to}`
        });
      }
      if (resultado.code === "STAGE_EVIDENCE_REQUIRED") {
        throw errors.STAGE_EVIDENCE_REQUIRED({
          message: "A validation-critical stage cannot be completed without evidence"
        });
      }
      if (resultado.code === "STAGE_THREAD_BEHIND") {
        throw errors.STAGE_THREAD_BEHIND({
          message: "The on-chain thread is behind the registry; retry in a moment"
        });
      }
      if (resultado.code === "STAGE_POLICY_DEADLINE_NOT_REACHED") {
        throw errors.STAGE_POLICY_DEADLINE_NOT_REACHED({
          message: "The stage policy needs other signers until its deadline"
        });
      }
      throw errors.STAGE_EVIDENCE_UNATTRIBUTED({
        message: "A validation-critical stage cannot be completed without evidence"
      });
    }

    return stageSchema.extend({ anchor: onChainEventSchema }).parse({
      ...resultado.stage,
      anchor: resultado.anchor
    });
  });
const transitionStageHandler = new OpenAPIHandler({ transitionStageProcedure });

router.patch(
  "/:id/state",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { via: "Stage", param: "id" }, membresias: ["developer"] }
  }),
  delegarAOrpc(transitionStageHandler, PREFIJO_ABSOLUTO, conUsuario)
);

export const stagesOrpcRouter = {
  stageDetailProcedure,
  updateStageProcedure,
  transitionStageProcedure
};

export default router;
