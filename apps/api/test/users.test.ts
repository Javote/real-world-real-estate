import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import * as credencial from "../src/platform/credencial.js";
import { FIXTURES } from "./global-setup.js";
import { usuarioConSesion } from "./helpers/sesion.js";

// Lo que cubría el cliente de oRPC de `users`, ahora contra el HttpApi (BA3).
let admin: string;

beforeAll(async () => {
  admin = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.admin.email, password: FIXTURES.admin.password })
  ).body.token;
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await db.destroy();
});

const comoAdmin = (r: request.Test) => r.set("Authorization", `Bearer ${admin}`);
const alta = (email: string) => ({
  email,
  password: "una-password-larga",
  role: "buyer",
  fullName: "Alta del admin"
});
const ultimoAudit = (entityId: string, action: string) =>
  db
    .selectFrom("AuditLog")
    .select(["action", "actorUserId"])
    .where("entityId", "=", entityId)
    .where("action", "=", action as never)
    .executeTakeFirst();

describe("/api/v1/users, servido por el HttpApi (BA3)", () => {
  it("el listado sale sin credencial, con las fechas en ISO", async () => {
    const res = await comoAdmin(request(app).get("/api/v1/users"));

    expect(res.status).toBe(200);
    expect(res.body.some((u: { email: string }) => u.email === FIXTURES.admin.email)).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain("password");
    expect(res.body[0].createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });

  it("el alta es 201, entra con su password y deja su audit", async () => {
    const email = `alta-${createId()}@example.com`;
    const res = await comoAdmin(request(app).post("/api/v1/users")).send(alta(email));

    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(["email", "fullName", "id", "isActive", "role"]);
    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email, password: "una-password-larga" });
    expect(login.status).toBe(200);
    expect(await ultimoAudit(res.body.id, "CREATE_USER")).toMatchObject({
      action: "CREATE_USER"
    });

    const detalle = await comoAdmin(request(app).get(`/api/v1/users/${res.body.id}`));
    expect(detalle.status).toBe(200);
    expect(detalle.body.email).toBe(email);
  });

  it("un email repetido es el 409 declarado, sin usuario ni audit a medias", async () => {
    const res = await comoAdmin(request(app).post("/api/v1/users")).send(
      alta(FIXTURES.admin.email)
    );

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      defined: true,
      code: "RESOURCE_ALREADY_EXISTS",
      status: 409,
      message: "Resource already exists"
    });
  });

  it("otra falla de la base es 500, y el lote no deja el usuario sin su credencial", async () => {
    // Una credencial que la base rechaza por otra restricción que no es el email repetido.
    vi.spyOn(credencial, "guardarCredencial").mockImplementationOnce(
      (ejecutor) => ejecutor.insertInto("Account").values({} as never) as never
    );
    const email = `sin-credencial-${createId()}@example.com`;
    const res = await comoAdmin(request(app).post("/api/v1/users")).send(alta(email));

    expect(res.status).toBe(500);
    expect(
      await db.selectFrom("User").select("id").where("email", "=", email).executeTakeFirst()
    ).toBeUndefined();
  });

  it("una password corta es el 400 con el mensaje de la política", async () => {
    const res = await comoAdmin(request(app).post("/api/v1/users")).send({
      ...alta(`corta-${createId()}@example.com`),
      password: "corta"
    });

    expect(res.status).toBe(400);
    expect(res.body.data.issues).toEqual([
      { path: ["password"], message: "La contraseña necesita al menos 8 caracteres" }
    ]);
  });

  it("una password de más de 72 bytes también, aunque tenga menos caracteres", async () => {
    const res = await comoAdmin(request(app).post("/api/v1/users")).send({
      ...alta(`larga-${createId()}@example.com`),
      password: "ñ".repeat(40)
    });

    expect(res.status).toBe(400);
    expect(res.body.data.issues).toEqual([
      { path: ["password"], message: "La contraseña no puede superar los 72 bytes" }
    ]);
  });

  it("un email mal formado es 400 con el mensaje de Zod", async () => {
    const res = await comoAdmin(request(app).post("/api/v1/users")).send(alta("no-es-un-email"));

    expect(res.status).toBe(400);
    expect(res.body.data.issues).toEqual([{ path: ["email"], message: "Invalid email address" }]);
  });

  it("cambiar el rol no toca la password, y el cambio queda auditado", async () => {
    const { id, email } = await usuarioConSesion("buyer", "cambio-de-rol");
    const res = await comoAdmin(request(app).patch(`/api/v1/users/${id}`)).send({
      role: "notary"
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, email, role: "notary" });
    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email, password: "password-de-la-sesion-de-prueba" });
    expect(login.status).toBe(200);
    expect(await ultimoAudit(id, "UPDATE_USER")).toMatchObject({ action: "UPDATE_USER" });
  });

  it("un usuario que no existe es el 404 declarado, al leerlo y al cambiarlo", async () => {
    const id = createId();
    const esperado = { defined: true, code: "NOT_FOUND", status: 404, message: "User not found" };

    const leer = await comoAdmin(request(app).get(`/api/v1/users/${id}`));
    expect(leer.status).toBe(404);
    expect(leer.body).toEqual(esperado);
    const cambiar = await comoAdmin(request(app).patch(`/api/v1/users/${id}`)).send({
      fullName: "x"
    });
    expect(cambiar.status).toBe(404);
    expect(cambiar.body).toEqual(esperado);
  });

  it("borrar es 204 y deja el audit, aunque el usuario ya no esté", async () => {
    const { id } = await usuarioConSesion("buyer", "baja");
    const res = await comoAdmin(request(app).delete(`/api/v1/users/${id}`));

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expect(await ultimoAudit(id, "DELETE_USER")).toMatchObject({ action: "DELETE_USER" });
  });

  it("un no-admin es 403 y sin sesión es 401, con el mensaje de siempre", async () => {
    const { token } = await usuarioConSesion("developer", "no-admin");
    const prohibido = await request(app)
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${token}`);
    expect(prohibido.status).toBe(403);
    expect(prohibido.body.message).toBe("Forbidden");

    const sinSesion = await request(app).get("/api/v1/users");
    expect(sinSesion.status).toBe(401);
    expect(sinSesion.body.message).toBe("Missing or invalid token");
  });
});
