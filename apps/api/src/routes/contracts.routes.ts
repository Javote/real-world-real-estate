import { contractReleaseSchema, cuidParamSchema } from "@plataforma/shared";
import { Router } from "express";
import { z } from "zod";
import { reconciliarParaLectura } from "../domain/reconcile.js";
import { db } from "../lib/db.js";
import { delegarAOrpc, OpenAPIHandler, os } from "../lib/orpc.js";
import { authenticate, authorize, CUALQUIER_ROL } from "../middlewares/auth.js";
import { paramValidator } from "../middlewares/validate-params.js";

const PREFIJO_ABSOLUTO = "/api/v1/contracts";

const router = Router();

router.param("contractId", paramValidator(cuidParamSchema));

router.use(authenticate);

const releasesProcedure = os
  .route({ method: "GET", path: "/{contractId}/releases" })
  .input(z.strictObject({ contractId: cuidParamSchema }))
  .output(z.array(contractReleaseSchema))
  .handler(async ({ input }) => {
    await reconciliarParaLectura({
      projectIds: db
        .selectFrom("Unit")
        .select("Unit.projectId")
        .where("id", "in", (eb) =>
          eb.selectFrom("Contract").select("unitId").where("Contract.id", "=", input.contractId)
        )
    });

    return db
      .selectFrom("PaymentAttestation")
      .leftJoin("OnChainEvent", (join) =>
        join
          .onRef("OnChainEvent.referenceId", "=", "PaymentAttestation.id")
          .on("OnChainEvent.eventType", "=", "PAYMENT_RELEASE")
      )
      .select([
        "PaymentAttestation.id as id",
        "PaymentAttestation.stageNumber as stageNumber",
        "PaymentAttestation.amountMinorUnits as amountMinorUnits",
        "PaymentAttestation.releasedAt as releasedAt",
        "OnChainEvent.commitment as commitment",
        "OnChainEvent.txid as txid",
        "OnChainEvent.status as anchorStatus"
      ])
      .where("PaymentAttestation.contractId", "=", input.contractId)
      .orderBy("PaymentAttestation.stageNumber", "asc")
      .execute();
  });
const releasesHandler = new OpenAPIHandler({ releasesProcedure });

router.get(
  "/:contractId/releases",
  authorize({
    roles: CUALQUIER_ROL,
    acceso: {
      alguna: [
        { dueño: { via: "Contract", param: "contractId" } },
        {
          proyecto: { via: "Contract", param: "contractId" },
          membresias: ["developer", "buyer", "verifier"]
        }
      ]
    }
  }),
  delegarAOrpc(releasesHandler, PREFIJO_ABSOLUTO)
);

export const contractsOrpcRouter = {
  releasesProcedure
};

export default router;
