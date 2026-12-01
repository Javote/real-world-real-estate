import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createId } from "../src/db/id.js";
import { anchorCommitmentEvent } from "../src/domain/anchoring.js";
import { transitionStage } from "../src/domain/stage-transition.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { compuerta } from "./helpers/compuerta.js";
import { crearStageMinteado } from "./helpers/stages.js";

// AUDITORIA-2026-12-01 H1: el CAS del stage y su evento entran en el mismo lote, y el `eventIndex`
// se calcula en la sentencia que inserta. Un anclaje de evidencia en el medio ya no lo choca.

let proyecto: string;
let actor: string;

beforeAll(async () => {
  proyecto = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  actor = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.activo.email)
      .executeTakeFirstOrThrow()
  ).id;
});

afterAll(async () => {
  await db.destroy();
});

const eventosDe = (stageId: string) =>
  db
    .selectFrom("OnChainEvent")
    .select(["eventIndex", "eventType", "toState", "status"])
    .where("stageId", "=", stageId)
    .orderBy("eventIndex", "asc")
    .execute();

describe("el stage y su evento (H1)", () => {
  it("un anclaje de evidencia entre la lectura y la escritura de la transición no la rompe", async () => {
    const stage = await crearStageMinteado({
      projectId: proyecto,
      name: "H1",
      sequenceOrder: 994_001,
      validationCritical: false,
      actorUserId: actor
    });
    await transitionStage({ stageId: stage.id, to: "InProgress", actorUserId: actor });

    const c = compuerta("selectFrom", "Stage", "despues");
    const transicion = transitionStage({ stageId: stage.id, to: "Observed", actorUserId: actor });
    await c.llego;
    await anchorCommitmentEvent({
      projectId: proyecto,
      stageId: stage.id,
      eventType: "EVIDENCE_ANCHOR",
      commitment: "c".repeat(64),
      reference: createId()
    });
    c.soltar();
    const resultado = await transicion;

    expect(resultado.ok).toBe(true);
    const eventos = await eventosDe(stage.id);
    expect(eventos.map((e) => [e.eventIndex, e.eventType, e.toState])).toEqual([
      [0, "STAGE_CREATED", "Pending"],
      [1, "STAGE_TRANSITION", "InProgress"],
      [2, "EVIDENCE_ANCHOR", null],
      [3, "STAGE_TRANSITION", "Observed"]
    ]);
    expect(eventos.at(-1)?.status).not.toBe("Failed");

    const siguiente = await transitionStage({
      stageId: stage.id,
      to: "InProgress",
      actorUserId: actor
    });
    expect(siguiente.ok && siguiente.anchor.status).not.toBe("Failed");
  });

  it("la transición que pierde el CAS no deja evento", async () => {
    const stage = await crearStageMinteado({
      projectId: proyecto,
      name: "H1 CAS",
      sequenceOrder: 994_002,
      validationCritical: false,
      actorUserId: actor
    });

    const c = compuerta("selectFrom", "Stage", "despues");
    const perdedora = transitionStage({ stageId: stage.id, to: "InProgress", actorUserId: actor });
    await c.llego;
    const ganadora = await transitionStage({
      stageId: stage.id,
      to: "InProgress",
      actorUserId: actor
    });
    c.soltar();

    expect(ganadora.ok).toBe(true);
    expect(await perdedora).toMatchObject({ ok: false, code: "STAGE_TRANSITION_INVALID" });
    const transiciones = (await eventosDe(stage.id)).filter(
      (e) => e.eventType === "STAGE_TRANSITION"
    );
    expect(transiciones).toHaveLength(1);
  });

  it("dos anclajes de evidencia a la vez sobre el mismo stage no chocan por el índice", async () => {
    const stage = await crearStageMinteado({
      projectId: proyecto,
      name: "H1 evidencia",
      sequenceOrder: 994_003,
      validationCritical: false,
      actorUserId: actor
    });
    const anclar = (n: string) =>
      anchorCommitmentEvent({
        projectId: proyecto,
        stageId: stage.id,
        eventType: "EVIDENCE_ANCHOR",
        commitment: n.repeat(64),
        reference: createId()
      });

    await Promise.all([anclar("d"), anclar("e"), anclar("f")]);

    expect((await eventosDe(stage.id)).map((e) => e.eventIndex)).toEqual([0, 1, 2, 3]);
  });
});
