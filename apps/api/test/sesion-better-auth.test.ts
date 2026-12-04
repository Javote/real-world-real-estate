import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import request from "supertest";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { db } from "../src/lib/db.js";
import { sql } from "../src/lib/kysely.js";
import { auth } from "../src/platform/better-auth.js";
import { requireBetterAuthSecret } from "../src/platform/config.js";
import { FIXTURES } from "./global-setup.js";
import { usuarioConSesion } from "./helpers/sesion.js";

const login = (email: string, password: string) =>
  request(app).post("/api/v1/auth/login").send({ email, password });

const me = (token: string) =>
  request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${token}`);

const tokenDeAdmin = async () =>
  (await login(FIXTURES.admin.email, FIXTURES.admin.password)).body.token as string;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

afterAll(async () => {
  await db.destroy();
});

describe("requireBetterAuthSecret (D-042)", () => {
  it.each([
    ["no está definida", {}],
    ["está vacía, como en .env.example", { BETTER_AUTH_SECRET: "" }],
    ["es solo espacios", { BETTER_AUTH_SECRET: "   \n\t " }]
  ])("revienta si la variable %s", (_caso, env) => {
    expect(() => requireBetterAuthSecret(env)).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("devuelve el secreto recortado: los dashboards pegan espacios", () => {
    expect(requireBetterAuthSecret({ BETTER_AUTH_SECRET: "  un-secreto\n" })).toBe("un-secreto");
  });

  it("importar Better Auth sin secreto falla: la API no llega a escuchar", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    await expect(import("../src/platform/better-auth.js")).rejects.toThrow(/BETTER_AUTH_SECRET/);
  });

  it("la migración tampoco corre sin secreto, y no toca la base", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "migrar-sin-secreto-"));
    const archivo = path.join(dir, "base.db");
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    const { migrar } = await import("../src/db/migrate.js");

    await expect(migrar(`file:${archivo}`)).rejects.toThrow(/BETTER_AUTH_SECRET/);
    expect(existsSync(archivo)).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("el token de sesión (bearer con requireSignature)", () => {
  it("el que devuelve el login entra", async () => {
    const { token } = await usuarioConSesion("developer");
    expect((await me(token)).status).toBe(200);
  });

  it("el token de la base sin su firma no entra: una copia de la base no alcanza", async () => {
    const { token } = await usuarioConSesion("developer");
    const [crudo] = token.split(".");
    const enLaBase = await db
      .selectFrom("Session")
      .select("token")
      .where("token", "=", crudo as string)
      .executeTakeFirst();
    expect(enLaBase).toBeDefined();

    const res = await me(crudo as string);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      defined: false,
      code: "UNAUTHORIZED",
      status: 401,
      message: "Invalid token"
    });
  });

  it("con la firma alterada no entra", async () => {
    const { token } = await usuarioConSesion("developer");
    const [crudo, firma] = token.split(".") as [string, string];
    const otra = `${firma.slice(0, -2)}${firma.endsWith("AA") ? "BB" : "AA"}`;
    expect((await me(`${crudo}.${otra}`)).status).toBe(401);
  });

  it("una sesión vencida no entra", async () => {
    const { id, token } = await usuarioConSesion("developer");
    await db
      .updateTable("Session")
      .set({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .where("userId", "=", id)
      .execute();
    expect((await me(token)).status).toBe(401);
  });

  it("vence a los 7 días, como el JWT, y leerla no la estira", async () => {
    const { id, token } = await usuarioConSesion("developer");
    const antes = await db
      .selectFrom("Session")
      .select("expiresAt")
      .where("userId", "=", id)
      .executeTakeFirstOrThrow();
    const dias = (Date.parse(antes.expiresAt) - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(6.99);
    expect(dias).toBeLessThanOrEqual(7);

    await me(token);
    const despues = await db
      .selectFrom("Session")
      .select("expiresAt")
      .where("userId", "=", id)
      .executeTakeFirstOrThrow();
    expect(despues.expiresAt).toBe(antes.expiresAt);
  });

  it("no guarda la IP ni el user agent de quien entra", async () => {
    const { id } = await usuarioConSesion("developer");
    const sesion = await db
      .selectFrom("Session")
      .select(["ipAddress", "userAgent"])
      .where("userId", "=", id)
      .executeTakeFirstOrThrow();
    expect(sesion).toEqual({ ipAddress: "", userAgent: "" });
  });
});

describe("POST /auth/login sobre Better Auth", () => {
  it("un usuario sin credencial no entra, igual que con la password mal", async () => {
    const { id, email } = await usuarioConSesion("buyer");
    await db.deleteFrom("Account").where("userId", "=", id).execute();
    const res = await login(email, "password-de-la-sesion-de-prueba");
    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid credentials");
  });

  it("un usuario baneado (el flag de Better Auth) tampoco: 401, no el 403 de Better Auth", async () => {
    const { id, email } = await usuarioConSesion("buyer");
    await db.updateTable("User").set({ banned: true }).where("id", "=", id).execute();
    const res = await login(email, "password-de-la-sesion-de-prueba");
    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid credentials");
  });

  it("si Better Auth falla por otra cosa, 500: no se confunde con credenciales malas", async () => {
    vi.spyOn(auth.api, "signInEmail").mockResolvedValueOnce(
      new Response(null, { status: 500 }) as never
    );
    const res = await login(FIXTURES.activo.email, FIXTURES.activo.password);
    expect(res.status).toBe(500);
  });
});

describe("el admin sobre usuarios (/users)", () => {
  it("desactivar revoca las sesiones emitidas en el mismo lote", async () => {
    const admin = await tokenDeAdmin();
    const { id, token } = await usuarioConSesion("developer");

    const res = await request(app)
      .patch(`/api/v1/users/${id}`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ isActive: false });
    expect(res.status).toBe(200);

    expect(await db.selectFrom("Session").select("id").where("userId", "=", id).execute()).toEqual(
      []
    );
    const despues = await me(token);
    expect(despues.status).toBe(401);
    expect(despues.body).toEqual({
      defined: false,
      code: "UNAUTHORIZED",
      status: 401,
      message: "Invalid token"
    });
  });

  it("cambiar la password la escribe en la credencial: la nueva entra y la vieja no", async () => {
    const admin = await tokenDeAdmin();
    const { id, email } = await usuarioConSesion("developer");

    const res = await request(app)
      .patch(`/api/v1/users/${id}`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ password: "una password nueva y larga" });
    expect(res.status).toBe(200);

    expect((await login(email, "password-de-la-sesion-de-prueba")).status).toBe(401);
    expect((await login(email, "una password nueva y larga")).status).toBe(200);
    expect(
      await db.selectFrom("Account").select("id").where("userId", "=", id).execute()
    ).toHaveLength(1);
  });

  it("crear un usuario le crea la credencial: entra con la password que le pusieron", async () => {
    const admin = await tokenDeAdmin();
    const email = `creado-${Date.now()}@example.com`;
    const res = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${admin}`)
      .send({ email, password: "password del alta, larga", fullName: "Creado", role: "notary" });
    expect(res.status).toBe(201);

    const entra = await login(email, "password del alta, larga");
    expect(entra.status).toBe(200);
    expect(entra.body.user).toEqual({
      id: res.body.id,
      email,
      role: "notary",
      fullName: "Creado"
    });
  });

  it("borrar un usuario borra su credencial y sus sesiones", async () => {
    const admin = await tokenDeAdmin();
    const { id, token } = await usuarioConSesion("developer");

    const res = await request(app)
      .delete(`/api/v1/users/${id}`)
      .set("Authorization", `Bearer ${admin}`);
    expect(res.status).toBe(204);

    expect(await db.selectFrom("Account").select("id").where("userId", "=", id).execute()).toEqual(
      []
    );
    expect(await db.selectFrom("Session").select("id").where("userId", "=", id).execute()).toEqual(
      []
    );
    expect((await me(token)).status).toBe(401);
  });

  it("el rol sale de la base en cada pedido: bajarlo vale para el token ya emitido", async () => {
    const { id, token } = await usuarioConSesion("developer");
    const proyectos = () =>
      request(app).get("/api/v1/developer/projects").set("Authorization", `Bearer ${token}`);

    expect((await proyectos()).status).toBe(200);
    await db.updateTable("User").set({ role: "buyer" }).where("id", "=", id).execute();
    expect((await proyectos()).status).toBe(403);
  });
});

describe("el handler HTTP de Better Auth no se monta (D-109)", () => {
  it.each([
    ["post", "/api/auth/sign-in/email"],
    ["post", "/api/auth/sign-up/email"],
    ["get", "/api/auth/get-session"],
    ["post", "/api/v1/auth/sign-up/email"],
    ["post", "/api/v1/auth/sign-in/email"]
  ] as const)("%s %s es el 404 de la app", async (metodo, ruta) => {
    const res = await request(app)[metodo](ruta).send({
      email: FIXTURES.admin.email,
      password: FIXTURES.admin.password,
      name: "x"
    });

    expect(res.status).toBe(404);
    expect(res.headers["set-auth-token"]).toBeUndefined();
  });
});

describe("lo que Better Auth escribe en User guarda las fechas en ms", () => {
  const tipoDe = async (id: string) =>
    (
      await sql<{ c: string; u: string }>`
        SELECT typeof("createdAt") AS c, typeof("updatedAt") AS u FROM "User" WHERE "id" = ${id}
      `.execute(db)
    ).rows[0];

  it("crear y cambiar el rol por su API dejan enteros, que la app lee como Date", async () => {
    const headers = new Headers({ authorization: `Bearer ${await tokenDeAdmin()}` });
    const { user } = await auth.api.createUser({
      headers,
      body: {
        email: `por-better-auth-${Date.now()}@example.com`,
        password: "una password larga",
        name: "Por Better Auth",
        role: "verifier"
      }
    });
    expect(await tipoDe(user.id)).toEqual({ c: "integer", u: "integer" });

    await auth.api.setRole({ headers, body: { userId: user.id, role: "notary" } });
    expect(await tipoDe(user.id)).toEqual({ c: "integer", u: "integer" });

    const leido = await db
      .selectFrom("User")
      .select(["createdAt", "updatedAt", "role"])
      .where("id", "=", user.id)
      .executeTakeFirstOrThrow();
    expect(leido.createdAt).toBeInstanceOf(Date);
    expect(leido.updatedAt).toBeInstanceOf(Date);
    expect(leido.role).toBe("notary");
  });
});
