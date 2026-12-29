import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { avisarPlazos } from "../src/domain/plazos.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

// SPEC-902, decisión 11: el plazo de una etapa avisa 7 días antes y al vencer, desde la reconciliación.

const DIA = 24 * 60 * 60 * 1000;
const PLAZO = Date.parse("2098-06-30T12:00:00.000Z");
const POR_VENCER = "notifications.stage.dueSoon";
const VENCIDO = "notifications.stage.overdue";

let dev: string;
let admin: string;

beforeAll(async () => {
  const entrar = async (f: { email: string; password: string }) =>
    (await request(app).post("/api/v1/auth/login").send(f)).body.token as string;
  dev = await entrar(FIXTURES.activo);
  admin = await entrar(FIXTURES.admin);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await db.destroy();
});

let n = 0;
/** Un proyecto con plazo solo en su primera etapa: devuelve la primera y la segunda. */
async function etapas(plazo = PLAZO) {
  vi.stubEnv("HILOS_V2", "true");
  const res = await request(app)
    .post("/api/v1/developer/projects")
    .set("Authorization", `Bearer ${dev}`)
    .send({
      latitude: -34.6,
      longitude: -58.4,
      name: "Proyecto con plazo",
      slug: `plazo-${Date.now()}-${n++}`,
      stages: Array.from({ length: 10 }, (_, i) => ({
        weightBps: 1000,
        ...(i === 0 ? { deadline: new Date(plazo).toISOString() } : {})
      }))
    });
  expect(res.status).toBe(201);
  return { conPlazo: res.body.stages[0].id as string, sinPlazo: res.body.stages[1].id as string };
}

const el = (momento: number) => {
  vi.useFakeTimers({ toFake: ["Date"], now: momento });
  return avisarPlazos();
};

const avisosDe = async (stageId: string) =>
  (
    await db
      .selectFrom("Notification")
      .innerJoin("User", "User.id", "Notification.userId")
      .select(["Notification.titleKey", "Notification.paramsJson", "User.email"])
      .orderBy("Notification.createdAt")
      .execute()
  )
    .filter((a) => a.paramsJson?.includes(stageId))
    .map((a) => [a.titleKey, a.email]);

describe("los avisos del plazo de una etapa", () => {
  const { email } = FIXTURES.activo;

  it("avisa 7 días antes y al vencer, una vez cada uno, a los developers del proyecto", async () => {
    const { conPlazo, sinPlazo } = await etapas();

    await el(PLAZO - 7 * DIA - 1);
    expect(await avisosDe(conPlazo)).toEqual([]);

    expect(await el(PLAZO - 7 * DIA)).toBe(1);
    expect(await el(PLAZO)).toBe(0);
    expect(await avisosDe(conPlazo)).toEqual([[POR_VENCER, email]]);

    expect(await el(PLAZO + 1)).toBe(1);
    expect(await el(PLAZO + DIA)).toBe(0);
    expect(await avisosDe(conPlazo)).toEqual([
      [POR_VENCER, email],
      [VENCIDO, email]
    ]);
    expect(await avisosDe(sinPlazo)).toEqual([]);
  });

  it("un aviso leído tampoco se repite", async () => {
    const { conPlazo } = await etapas();
    await el(PLAZO - DIA);
    await db.updateTable("Notification").set({ readAt: new Date() }).execute();
    await el(PLAZO - DIA);
    expect(await avisosDe(conPlazo)).toEqual([[POR_VENCER, email]]);
  });

  it("una etapa completada no avisa", async () => {
    const { conPlazo } = await etapas();
    await db
      .updateTable("Stage")
      .set({ state: "Completed", certifiedAt: new Date() })
      .where("id", "=", conPlazo)
      .execute();
    await el(PLAZO - DIA);
    await el(PLAZO + DIA);
    expect(await avisosDe(conPlazo)).toEqual([]);
  });

  it("sale de la reconciliación, que dice cuántos fueron; la segunda corrida, ninguno", async () => {
    const { conPlazo } = await etapas(Date.now() + DIA);
    const reconciliar = async () => {
      const res = await request(app)
        .post("/api/v1/evidence/reconcile")
        .set("Authorization", `Bearer ${admin}`);
      expect(res.status).toBe(200);
      return res.body.avisosDePlazo;
    };
    expect(await reconciliar()).toBe(1);
    expect(await reconciliar()).toBe(0);
    expect(await avisosDe(conPlazo)).toEqual([[POR_VENCER, email]]);
  });
});
