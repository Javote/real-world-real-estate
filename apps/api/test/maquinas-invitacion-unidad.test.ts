import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { guardarCredencial, hashearPassword } from "../src/platform/credencial.js";
import { FIXTURES } from "./global-setup.js";
import { compuerta } from "./helpers/compuerta.js";

// AUDITORIA-2026-12-01 H4, H5 y H6: la invitación y la unidad se mueven por su máquina, en el
// `WHERE` de la misma sentencia. Cada carrera se fuerza con una compuerta: `Promise.all` no la produce.

const login = async (email: string) =>
  (await request(app).post("/api/v1/auth/login").send({ email, password: "maquinas-pass" })).body
    .token as string;

let proyecto: string;
let tokenDeveloper: string;
let developerId: string;

beforeAll(async () => {
  proyecto = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  tokenDeveloper = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password })
  ).body.token;
  developerId = (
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

async function unidad() {
  const id = createId();
  const ahora = new Date();
  await db
    .insertInto("Unit")
    .values({
      id,
      projectId: proyecto,
      unitReference: `MAQ-${id}`,
      status: "available",
      priceMinorUnits: 1000,
      currency: "USD",
      investorId: null,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  return id;
}

async function comprador() {
  const email = `maq-${createId()}@test.local`;
  const ahora = new Date();
  const id = createId();
  await db
    .insertInto("User")
    .values({
      id,
      email,
      fullName: "Comprador",
      role: "buyer",
      isActive: true,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  await guardarCredencial(db, id, await hashearPassword("maquinas-pass")).execute();
  return { email, token: await login(email) };
}

const invitar = (unitId: string, investorEmail: string) =>
  request(app)
    .post(`/api/v1/developer/projects/${proyecto}/invitations`)
    .set("Authorization", `Bearer ${tokenDeveloper}`)
    .send({ unitId, investorEmail, amountMinorUnits: 1000, currency: "USD" });

const responder = (id: string, accion: "accept" | "decline", token: string) =>
  request(app)
    .post(`/api/v1/investor/invitations/${id}/${accion}`)
    .set("Authorization", `Bearer ${token}`);

const estadoDe = async (unitId: string) => ({
  unidad: await db
    .selectFrom("Unit")
    .select(["status", "investorId"])
    .where("id", "=", unitId)
    .executeTakeFirstOrThrow(),
  pendientes: (
    await db
      .selectFrom("Invitation")
      .select("id")
      .where("unitId", "=", unitId)
      .where("status", "=", "pending")
      .execute()
  ).length
});

describe("invitar (H6)", () => {
  it("dos invitaciones a la vez sobre la misma unidad: una gana, la otra 409 UNIT_NOT_AVAILABLE", async () => {
    const u = await unidad();
    const c = compuerta("selectFrom", "Unit", "despues");
    const primera = invitar(u, "a@test.local").then((r) => r);
    await c.llego;
    const segunda = await invitar(u, "b@test.local");
    c.soltar();

    expect(segunda.status).toBe(201);
    const res = await primera;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("UNIT_NOT_AVAILABLE");
    expect(res.body.message).toBe("Unit is reserved, not available");
    expect(await estadoDe(u)).toMatchObject({ unidad: { status: "reserved" }, pendientes: 1 });
  });

  it("la invitación que pierde no deja audit", async () => {
    const u = await unidad();
    await invitar(u, "a@test.local");
    const res = await invitar(u, "b@test.local");
    expect(res.status).toBe(409);

    const audits = await db
      .selectFrom("AuditLog")
      .innerJoin("Invitation", "Invitation.id", "AuditLog.entityId")
      .select("AuditLog.id")
      .where("Invitation.unitId", "=", u)
      .where("AuditLog.action", "=", "CREATE_INVITATION")
      .execute();
    expect(audits).toHaveLength(1);
  });
});

describe("rechazar (H4 y H5)", () => {
  it("rechazar devuelve la unidad a available y deja su audit", async () => {
    const u = await unidad();
    const b = await comprador();
    const inv = (await invitar(u, b.email)).body.id as string;

    const res = await responder(inv, "decline", b.token);

    expect(res.status).toBe(204);
    expect(await estadoDe(u)).toMatchObject({ unidad: { status: "available" }, pendientes: 0 });
    const audit = await db
      .selectFrom("AuditLog")
      .select(["actorUserId"])
      .where("entityId", "=", inv)
      .where("action", "=", "DECLINE_INVITATION")
      .execute();
    expect(audit).toHaveLength(1);
  });

  it("un rechazo que leyó pending antes de que ganara la aceptación no pisa la venta", async () => {
    const u = await unidad();
    const b = await comprador();
    const inv = (await invitar(u, b.email)).body.id as string;

    const c = compuerta("selectFrom", "Invitation", "despues");
    const rechazo = responder(inv, "decline", b.token).then((r) => r);
    await c.llego;
    const aceptacion = await responder(inv, "accept", b.token);
    c.soltar();
    const res = await rechazo;

    expect(aceptacion.status).toBe(201);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe("Invitation already accepted");
    const fila = await db
      .selectFrom("Invitation")
      .select("status")
      .where("id", "=", inv)
      .executeTakeFirstOrThrow();
    expect(fila.status).toBe("accepted");
    expect((await estadoDe(u)).unidad.status).toBe("sold");
    const audits = await db
      .selectFrom("AuditLog")
      .select("id")
      .where("entityId", "=", inv)
      .where("action", "=", "DECLINE_INVITATION")
      .execute();
    expect(audits).toHaveLength(0);
  });

  it("rechazar una invitación de una unidad ya vendida no la vuelve a available", async () => {
    const u = await unidad();
    const b1 = await comprador();
    const b2 = await comprador();
    const vendida = (await invitar(u, b1.email)).body.id as string;
    expect((await responder(vendida, "accept", b1.token)).status).toBe(201);
    // Dos pendientes a la vez ya no existen (H6, `Invitation_pending_key`): la que queda colgada de una
    // unidad vendida es la de una base anterior a la 0016.
    const otra = createId();
    await db
      .insertInto("Invitation")
      .values({
        id: otra,
        projectId: proyecto,
        unitId: u,
        investorEmail: b2.email,
        amountMinorUnits: 1000,
        currency: "USD",
        status: "pending",
        createdById: developerId,
        createdAt: new Date(),
        respondedAt: null
      })
      .execute();

    expect((await responder(otra, "decline", b2.token)).status).toBe(204);

    expect((await estadoDe(u)).unidad).toMatchObject({ status: "sold" });
  });

  it("la base no admite una segunda invitación pendiente sobre la unidad (H6, segunda capa)", async () => {
    const u = await unidad();
    const b1 = await comprador();
    const b2 = await comprador();
    await invitar(u, b1.email);

    await expect(
      db
        .insertInto("Invitation")
        .values({
          id: createId(),
          projectId: proyecto,
          unitId: u,
          investorEmail: b2.email,
          amountMinorUnits: 1000,
          currency: "USD",
          status: "pending",
          createdById: developerId,
          createdAt: new Date(),
          respondedAt: null
        })
        .execute()
    ).rejects.toMatchObject({ code: "SQLITE_CONSTRAINT_UNIQUE" });

    expect(await estadoDe(u)).toMatchObject({ unidad: { status: "reserved" }, pendientes: 1 });
  });

  it("rechazar dos veces: la segunda es 409 y no toca la unidad", async () => {
    const u = await unidad();
    const b = await comprador();
    const inv = (await invitar(u, b.email)).body.id as string;
    expect((await responder(inv, "decline", b.token)).status).toBe(204);
    await invitar(u, "otro@test.local");

    const res = await responder(inv, "decline", b.token);

    expect(res.status).toBe(409);
    expect(res.body.message).toBe("Invitation already declined");
    expect(await estadoDe(u)).toMatchObject({ unidad: { status: "reserved" }, pendientes: 1 });
  });
});
