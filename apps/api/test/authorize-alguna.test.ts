import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

let contratoDeAjeno: string;

const tokenDe = async (f: { email: string; password: string }) =>
  (await request(app).post("/api/v1/auth/login").send({ email: f.email, password: f.password }))
    .body.token as string;

const releases = async (contrato: string, f: { email: string; password: string }) =>
  request(app)
    .get(`/api/v1/contracts/${contrato}/releases`)
    .set("Authorization", `Bearer ${await tokenDe(f)}`);

beforeAll(async () => {
  const ahora = new Date();
  const proyecto = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;

  const dueñoSinMembresia = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.ajeno.email)
      .executeTakeFirstOrThrow()
  ).id;

  const unidad = createId();
  await db
    .insertInto("Unit")
    .values({
      id: unidad,
      projectId: proyecto,
      unitReference: "ALG-1",
      status: "sold",
      priceMinorUnits: 5_000_000,
      currency: "USD",
      investorId: dueñoSinMembresia,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();

  contratoDeAjeno = createId();
  await db
    .insertInto("Contract")
    .values({
      id: contratoDeAjeno,
      unitId: unidad,
      investorId: dueñoSinMembresia,
      totalMinorUnits: 5_000_000,
      currency: "USD",
      signedAt: ahora,
      createdAt: ahora
    })
    .execute();
});

afterAll(async () => {
  await db.destroy();
});

describe("authorize · acceso disyuntivo (alguna)", () => {
  it("pasa el DUEÑO aunque no tenga membresía en el proyecto", async () => {
    expect((await releases(contratoDeAjeno, FIXTURES.ajeno)).status).toBe(200);
  });

  it("pasa el developer del proyecto aunque no sea el dueño", async () => {
    expect((await releases(contratoDeAjeno, FIXTURES.activo)).status).toBe(200);
  });

  it("otro comprador y el certifier del proyecto no ven los pagos de un contrato ajeno (M2-D1)", async () => {
    expect((await releases(contratoDeAjeno, FIXTURES.investor)).status).toBe(403);
    expect((await releases(contratoDeAjeno, FIXTURES.certificador)).status).toBe(403);
  });

  it("rechaza a quien no es ninguna de las dos cosas", async () => {
    expect((await releases(contratoDeAjeno, FIXTURES.notario)).status).toBe(403);
  });

  it("el admin pasa", async () => {
    expect((await releases(contratoDeAjeno, FIXTURES.admin)).status).toBe(200);
  });

  it("un contrato inexistente da 404, no 403 — las dos ramas coinciden", async () => {
    const res = await releases(createId(), FIXTURES.notario);

    expect(res.status).toBe(404);
    expect(res.body.message).toBe("Contract not found");
  });
});
