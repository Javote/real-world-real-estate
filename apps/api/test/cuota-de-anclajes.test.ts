import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { signToken } from "../src/lib/jwt.js";
import { VENTANA_DE_LA_CUOTA_MS } from "../src/platform/cuota-de-anclajes.js";

const ANTES = process.env.ANCHOR_DAILY_QUOTA;

afterEach(() => {
  if (ANTES === undefined) delete process.env.ANCHOR_DAILY_QUOTA;
  else process.env.ANCHOR_DAILY_QUOTA = ANTES;
});

afterAll(async () => {
  await db.destroy();
});

async function developerNuevo(): Promise<{ id: string; token: string }> {
  const id = createId();
  const email = `cuota-${id}@example.com`;
  const ahora = new Date();
  await db
    .insertInto("User")
    .values({
      id,
      email,
      passwordHash: "sin-login",
      fullName: "Developer de la cuota",
      role: "developer",
      isActive: true,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  return { id, token: signToken({ userId: id, role: "developer", email }) };
}

const alta = (token: string, slug: string) =>
  request(app)
    .post("/api/v1/developer/projects")
    .set("Authorization", `Bearer ${token}`)
    .send({ latitude: -34.6, longitude: -58.4, name: `Cuota ${slug}`, slug });

async function anclajesDe(userId: string): Promise<number> {
  const { n } = await db
    .selectFrom("OnChainEvent")
    .innerJoin("ProjectMember", "ProjectMember.projectId", "OnChainEvent.projectId")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where("ProjectMember.userId", "=", userId)
    .executeTakeFirstOrThrow();
  return Number(n);
}

describe("la cuota de anclajes por usuario (SPEC-701 R4)", () => {
  beforeEach(() => {
    process.env.ANCHOR_DAILY_QUOTA = "20";
  });

  it("un alta consume 10; la que no entra es 429 y no deja nada", async () => {
    const dev = await developerNuevo();

    expect((await alta(dev.token, `cuota-a-${dev.id}`)).status).toBe(201);
    expect((await alta(dev.token, `cuota-b-${dev.id}`)).status).toBe(201);

    const slug = `cuota-c-${dev.id}`;
    const res = await alta(dev.token, slug);

    expect(res.status).toBe(429);
    expect(res.body.code).toBe("ANCHOR_QUOTA_EXCEEDED");
    expect(res.body.data).toEqual({ quota: 20 });

    const proyecto = await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", slug)
      .executeTakeFirst();
    expect(proyecto).toBeUndefined();
    expect(await anclajesDe(dev.id)).toBe(20);
  });

  it("los eventos entran en el lote del alta: tres altas en paralelo con lugar para una, gana una", async () => {
    process.env.ANCHOR_DAILY_QUOTA = "10";
    const dev = await developerNuevo();

    const respuestas = await Promise.all(
      ["x", "y", "z"].map((sufijo) => alta(dev.token, `cuota-${sufijo}-${dev.id}`))
    );

    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 429, 429]);
    expect(await anclajesDe(dev.id)).toBe(10);
  });

  it("lo de hace más de 24 h no cuenta", async () => {
    process.env.ANCHOR_DAILY_QUOTA = "10";
    const dev = await developerNuevo();

    const primera = await alta(dev.token, `cuota-vieja-${dev.id}`);
    expect(primera.status).toBe(201);

    await db
      .updateTable("OnChainEvent")
      .set({ createdAt: new Date(Date.now() - VENTANA_DE_LA_CUOTA_MS - 60_000) })
      .where("projectId", "=", primera.body.id)
      .execute();

    expect((await alta(dev.token, `cuota-nueva-${dev.id}`)).status).toBe(201);
  });

  it("cuenta solo los proyectos del usuario: los de otro developer no le restan", async () => {
    process.env.ANCHOR_DAILY_QUOTA = "10";
    const uno = await developerNuevo();
    const otro = await developerNuevo();

    expect((await alta(uno.token, `cuota-uno-${uno.id}`)).status).toBe(201);
    expect((await alta(otro.token, `cuota-otro-${otro.id}`)).status).toBe(201);
  });
});
