import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { notifyProjectDevelopers } from "../src/domain/notify.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { crearStageMinteado } from "./helpers/stages.js";

// SPEC-902 G0-4: lo que resuelve el certifier le llega al developer, con su nota, y al comprador cuando
// la etapa queda completa (M2-D1).

let dev: string;
let certificador: string;
let projectId: string;

const login = async (f: { email: string; password: string }) =>
  (await request(app).post("/api/v1/auth/login").send(f)).body.token as string;

const idDe = async (email: string) =>
  (await db.selectFrom("User").select("id").where("email", "=", email).executeTakeFirstOrThrow())
    .id;

beforeAll(async () => {
  dev = await login(FIXTURES.activo);
  certificador = await login(FIXTURES.certificador);
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
});

afterAll(async () => {
  await db.destroy();
});

/** Una etapa en curso, sin evidencia que exigir: acá importa el aviso. */
async function etapaEnCurso() {
  const { id } = await crearStageMinteado({
    projectId,
    name: "Etapa con aviso",
    sequenceOrder: 8_000_000 + Math.floor(Math.random() * 1_000_000),
    validationCritical: false,
    actorUserId: await idDe(FIXTURES.activo.email)
  });
  await mover(id, "InProgress");
  return id;
}

async function mover(stageId: string, state: string) {
  const res = await request(app)
    .patch(`/api/v1/stages/${stageId}/state`)
    .set("Authorization", `Bearer ${dev}`)
    .send({ state });
  expect(res.status).toBe(200);
}

const fallar = (stageId: string, acto: "certify" | "observe", body: object = {}) =>
  request(app)
    .post(`/api/v1/certifier/stages/${stageId}/${acto}`)
    .set("Authorization", `Bearer ${certificador}`)
    .send(body);

const avisosDe = async (email: string, stageId: string) =>
  (
    await db
      .selectFrom("Notification")
      .select(["titleKey", "paramsJson"])
      .where("userId", "=", await idDe(email))
      .execute()
  )
    .filter((n) => n.paramsJson?.includes(stageId))
    .map((n) => n.titleKey);

const enAvance = async (stageId: string) => {
  const res = await request(app)
    .get("/api/v1/developer/progress")
    .set("Authorization", `Bearer ${dev}`);
  expect(res.status).toBe(200);
  return res.body.find((f: { stageId: string }) => f.stageId === stageId);
};

describe("el fallo del certifier llega a quien tiene que saberlo (SPEC-902 G0-4)", () => {
  it("observar avisa al developer, con la última nota en Avance, y no al comprador", async () => {
    const stageId = await etapaEnCurso();
    expect(await enAvance(stageId)).toMatchObject({ observationNote: null, noticeIds: [] });

    expect((await fallar(stageId, "observe", { note: "Falta el acta de la losa" })).status).toBe(
      201
    );
    expect(await enAvance(stageId)).toMatchObject({
      state: "Observed",
      observationNote: "Falta el acta de la losa"
    });
    expect(await avisosDe(FIXTURES.activo.email, stageId)).toEqual([
      "notifications.stage.observed"
    ]);
    expect(await avisosDe(FIXTURES.investor.email, stageId)).toEqual([]);

    // Retomada, la nota deja de estar vigente; observada otra vez, vale la nueva.
    await mover(stageId, "InProgress");
    expect((await enAvance(stageId)).observationNote).toBeNull();
    await fallar(stageId, "observe", { note: "Ahora falta la firma" });
    expect((await enAvance(stageId)).observationNote).toBe("Ahora falta la firma");
  });

  it("leer el aviso lo saca de Avance", async () => {
    const stageId = await etapaEnCurso();
    await fallar(stageId, "observe", { note: "Falta el acta" });
    const [aviso] = (await enAvance(stageId)).noticeIds;

    const leer = await request(app)
      .patch(`/api/v1/notifications/${aviso}/read`)
      .set("Authorization", `Bearer ${dev}`);
    expect(leer.status).toBe(204);
    expect((await enAvance(stageId)).noticeIds).toEqual([]);
  });

  it("certificar avisa al developer y al comprador", async () => {
    const stageId = await etapaEnCurso();
    expect((await fallar(stageId, "certify")).status).toBe(201);

    expect(await avisosDe(FIXTURES.activo.email, stageId)).toEqual([
      "notifications.stage.completed"
    ]);
    const delComprador = await avisosDe(FIXTURES.investor.email, stageId);
    expect(new Set(delComprador)).toEqual(new Set(["notifications.stage.completed"]));
  });

  it("un proyecto sin developer no avisa a nadie, y no falla", async () => {
    const titleKey = `test.${createId()}`;
    await notifyProjectDevelopers(createId(), { category: "stage", titleKey });
    expect(
      await db.selectFrom("Notification").select("id").where("titleKey", "=", titleKey).execute()
    ).toEqual([]);
  });
});
