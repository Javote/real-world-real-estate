import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

let token: string;

beforeAll(async () => {
  const res = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password });
  token = res.body.token;
});

afterAll(async () => {
  await db.destroy();
});

describe("PATCH /api/v1/profile/notifications", () => {
  it("un primer PATCH con una sola clave devuelve las 5, con default true en las demás", async () => {
    const res = await request(app)
      .patch("/api/v1/profile/notifications")
      .set("Authorization", `Bearer ${token}`)
      .send({ stage: false });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      stage: false,
      document: true,
      release: true,
      signature: true,
      certificate: true
    });
  });

  it("un segundo PATCH conserva lo guardado antes y solo pisa la clave nueva", async () => {
    const res = await request(app)
      .patch("/api/v1/profile/notifications")
      .set("Authorization", `Bearer ${token}`)
      .send({ document: false });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      stage: false,
      document: false,
      release: true,
      signature: true,
      certificate: true
    });
  });
});

describe("GET y PATCH /api/v1/profile, servidos por el HttpApi (BA3)", () => {
  it("el perfil sale sin credencial, con las fechas en ISO", async () => {
    const res = await request(app).get("/api/v1/profile").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.email).toBe(FIXTURES.activo.email);
    expect(Object.keys(res.body).sort()).toEqual([
      "createdAt",
      "email",
      "fullName",
      "id",
      "isActive",
      "notificationPrefsJson",
      "role",
      "updatedAt"
    ]);
    expect(res.body.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });

  it("cambiar el nombre lo guarda, lo devuelve y deja su audit", async () => {
    const res = await request(app)
      .patch("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ fullName: "Dev Renombrado" });

    expect(res.status).toBe(200);
    expect(res.body.fullName).toBe("Dev Renombrado");
    const audit = await db
      .selectFrom("AuditLog")
      .select(["action", "canal"])
      .where("entityId", "=", res.body.id)
      .where("action", "=", "UPDATE_PROFILE")
      .orderBy("createdAt", "desc")
      .executeTakeFirst();
    expect(audit).toEqual({ action: "UPDATE_PROFILE", canal: "web" });

    await request(app)
      .patch("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ fullName: FIXTURES.activo.fullName });
  });

  it("un nombre vacío es el 400 de oRPC, con el issue en su clave", async () => {
    const res = await request(app)
      .patch("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ fullName: "" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "BAD_REQUEST", message: "Input validation failed" });
    expect(res.body.data.issues[0].path).toEqual(["fullName"]);
  });

  it("una clave de más es 400, como con el strictObject: no se ignora", async () => {
    const res = await request(app)
      .patch("/api/v1/profile/notifications")
      .set("Authorization", `Bearer ${token}`)
      .send({ role: "admin" });

    expect(res.status).toBe(400);
    expect(res.body.data.issues.map((i: { path: unknown }) => i.path)).toEqual([["role"]]);
  });

  it("sin sesión es 401, con el mismo mensaje que antes", async () => {
    const res = await request(app).get("/api/v1/profile");

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Missing or invalid token");
  });
});
