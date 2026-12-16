import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Effect } from "effect";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import app from "../src/app.js";
import { agenteToken, emitir, listar, main, revocar } from "../src/db/agente-token.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { authenticate, authorize } from "../src/middlewares/auth.js";
import { FUERA_DEL_ALCANCE } from "../src/platform/agente.js";
import { audit } from "../src/platform/audit.js";
import { auth } from "../src/platform/better-auth.js";
import { procedimiento } from "../src/platform/procedimiento.js";
import { montarRouter } from "../src/platform/router.js";
import { Audit } from "../src/platform/servicios/audit.js";
import { correr } from "../src/platform/servicios/correr.js";
import { alcanceDe, rolPermite } from "../src/platform/tokens-de-agente.js";
import { FIXTURES } from "./global-setup.js";
import { usuarioConSesion } from "./helpers/sesion.js";
import { crearStageMinteado } from "./helpers/stages.js";

// P4 (SPEC-701 R5): el token de agente es una clave de `apiKey`, entra por el mismo `Authorization`
// que la web, su alcance acota las rutas por clase, y el audit dice `agente` sin que el handler lo pase.

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function ultimoAudit(action: string, entityId: string) {
  return db
    .selectFrom("AuditLog")
    .select(["canal", "metadataJson", "actorUserId"])
    .where("action", "=", action)
    .where("entityId", "=", entityId)
    .orderBy("createdAt", "desc")
    .executeTakeFirstOrThrow();
}

let devId: string;
let projectId: string;
let lectura: string;
let escritura: string;

beforeAll(async () => {
  devId = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.activo.email)
      .executeTakeFirstOrThrow()
  ).id;
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  lectura = (await emitir(FIXTURES.activo.email, "claude-code-lectura", "lectura")).token;
  escritura = (await emitir(FIXTURES.activo.email, "claude-code", "escritura")).token;
});

afterAll(async () => {
  await db.destroy();
});

describe("emitir", () => {
  it("da un pnx_ que en la base queda hasheado, con su alcance y 90 días, y lo audita", async () => {
    const { token, tokenId, expiresAt } = await emitir(FIXTURES.activo.email, "cursor", "lectura");

    expect(token).toMatch(/^pnx_/);
    const fila = await db
      .selectFrom("ApiKey")
      .selectAll()
      .where("id", "=", tokenId)
      .executeTakeFirstOrThrow();
    expect(fila.key).not.toBe(token);
    expect(fila.key).not.toContain(token.slice(4));
    expect(fila.referenceId).toBe(devId);
    expect(JSON.parse(fila.permissions as string)).toEqual({ agente: ["lectura"] });
    expect(fila.rateLimitEnabled).toBe(0);
    const dias = (expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(89.9);
    expect(dias).toBeLessThanOrEqual(90);

    const fila2 = await ultimoAudit("ISSUE_AGENT_TOKEN", devId);
    expect(fila2.canal).toBe("web");
    expect(fila2.actorUserId).toBeNull();
    expect(JSON.parse(fila2.metadataJson as string)).toMatchObject({
      origen: "comando",
      tokenId,
      nombre: "cursor",
      alcance: "lectura"
    });
  });

  it("solo a quien el rol se lo admite: buyer, lectura; verifier, notary y admin, nada", async () => {
    await expect(emitir(FIXTURES.investor.email, "x", "escritura")).rejects.toThrow(
      "El rol buyer no admite tokens de escritura."
    );
    await expect(emitir(FIXTURES.investor.email, "x", "lectura")).resolves.toMatchObject({
      token: expect.stringMatching(/^pnx_/)
    });
    for (const quien of [FIXTURES.certificador, FIXTURES.notario, FIXTURES.admin]) {
      await expect(emitir(quien.email, "x", "lectura")).rejects.toThrow("no admite tokens");
    }
  });

  it("a un usuario inactivo o que no existe, no", async () => {
    await expect(emitir(FIXTURES.inactivo.email, "x", "lectura")).rejects.toThrow(
      "No hay un usuario activo con ese email."
    );
    await expect(emitir("nadie@test.local", "x", "lectura")).rejects.toThrow(
      "No hay un usuario activo con ese email."
    );
  });

  it("si el audit falla, la clave no queda viva", async () => {
    const original = db.insertInto.bind(db);
    const insertar = vi.spyOn(db, "insertInto").mockImplementation(((tabla: "AuditLog") => {
      if (tabla === "AuditLog") throw new Error("audit caído");
      return original(tabla);
    }) as typeof db.insertInto);
    const antes = await db
      .selectFrom("ApiKey")
      .select("id")
      .where("referenceId", "=", devId)
      .execute();

    await expect(emitir(FIXTURES.activo.email, "sin-audit", "lectura")).rejects.toThrow(
      "audit caído"
    );
    insertar.mockRestore();

    const nueva = await db
      .selectFrom("ApiKey")
      .select(["enabled"])
      .where("referenceId", "=", devId)
      .where(
        "id",
        "not in",
        antes.map((a) => a.id)
      )
      .executeTakeFirstOrThrow();
    expect(nueva.enabled).toBe(0);
  });
});

describe("la sesión de un token", () => {
  it("entra con el usuario del token, también por oRPC", async () => {
    const res = await request(app).get("/api/v1/developer/projects").set(bearer(lectura));
    expect(res.status).toBe(200);

    const comprador = await emitir(FIXTURES.investor.email, "lector", "lectura");
    const orpc = await request(app)
      .get("/api/v1/notifications/unread-count")
      .set(bearer(comprador.token));
    expect(orpc.status).toBe(200);
  });

  it("revocado da 401, y revocarlo de nuevo no hace nada", async () => {
    const { token, tokenId } = await emitir(FIXTURES.activo.email, "a-revocar", "lectura");
    expect((await request(app).get("/api/v1/profile").set(bearer(token))).status).toBe(200);

    expect(await revocar(tokenId)).toBe(true);
    const res = await request(app).get("/api/v1/profile").set(bearer(token));
    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid token");

    const fila = await ultimoAudit("REVOKE_AGENT_TOKEN", devId);
    expect(JSON.parse(fila.metadataJson as string)).toEqual({
      origen: "comando",
      tokenId,
      nombre: "a-revocar"
    });

    expect(await revocar(tokenId)).toBe(false);
    await expect(revocar("no-existe")).rejects.toThrow("No hay un token con ese id.");
  });

  it("vencido da 401", async () => {
    const { token, tokenId } = await emitir(FIXTURES.activo.email, "a-vencer", "lectura");
    await db
      .updateTable("ApiKey")
      .set({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .where("id", "=", tokenId)
      .execute();

    expect((await request(app).get("/api/v1/profile").set(bearer(token))).status).toBe(401);
  });

  it("inventado, o con permisos que no son un alcance, da 401", async () => {
    expect((await request(app).get("/api/v1/profile").set(bearer("pnx_inventado"))).status).toBe(
      401
    );

    const { token, tokenId } = await emitir(FIXTURES.activo.email, "doble", "lectura");
    await db
      .updateTable("ApiKey")
      .set({ permissions: JSON.stringify({ agente: ["lectura", "escritura"] }) })
      .where("id", "=", tokenId)
      .execute();
    expect((await request(app).get("/api/v1/profile").set(bearer(token))).status).toBe(401);
  });

  it("si la verificación falla, 401 y no un 500", async () => {
    const verificar = vi
      .spyOn(auth.api, "verifyApiKey")
      .mockRejectedValueOnce(new Error("base caída"));
    const res = await request(app).get("/api/v1/profile").set(bearer(lectura));
    verificar.mockRestore();
    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid token");
  });

  it("desactivar al usuario lo corta, y un rol que ya no admite el alcance también", async () => {
    const { id, email } = await usuarioConSesion("developer", "agente");
    const { token } = await emitir(email, "efimero", "escritura");
    expect((await request(app).get("/api/v1/profile").set(bearer(token))).status).toBe(200);

    await db.updateTable("User").set({ role: "buyer" }).where("id", "=", id).execute();
    const degradado = await request(app).get("/api/v1/profile").set(bearer(token));
    expect(degradado.status).toBe(401);
    expect(degradado.body.message).toBe("Invalid token");

    await db.updateTable("User").set({ isActive: false }).where("id", "=", id).execute();
    const inactivo = await request(app).get("/api/v1/profile").set(bearer(token));
    expect(inactivo.status).toBe(401);
    expect(inactivo.body.message).toBe("User not active");
  });
});

describe("el alcance contra la clase de la ruta", () => {
  it("lectura no muta: una ruta `libre` es 403 antes de mirar el rol o el body", async () => {
    const res = await request(app)
      .patch("/api/v1/profile")
      .set(bearer(lectura))
      .send({ fullName: "Otro nombre" });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe(FUERA_DEL_ALCANCE);
  });

  it("escritura muta, pero nunca una ruta `nunca`, aunque el rol tampoco la tenga", async () => {
    const usuarios = await request(app).get("/api/v1/users").set(bearer(escritura));
    expect(usuarios.status).toBe(403);
    expect(usuarios.body.message).toBe(FUERA_DEL_ALCANCE);

    const metricas = await request(app).get("/api/v1/admin/pilot-metrics").set(bearer(escritura));
    expect(metricas.status).toBe(403);
    expect(metricas.body.message).toBe(FUERA_DEL_ALCANCE);
  });

  it("por oRPC, lectura tampoco muta", async () => {
    const comprador = await emitir(FIXTURES.investor.email, "lector-orpc", "lectura");
    const res = await request(app)
      .patch(`/api/v1/notifications/${createId()}/read`)
      .set(bearer(comprador.token));
    expect(res.status).toBe(403);
    expect(res.body.message).toBe(FUERA_DEL_ALCANCE);
  });

  it("un procedimiento sin clase es `nunca`", async () => {
    const sinClase = procedimiento({ roles: ["developer"], acceso: "soloRol" })
      .route({ method: "GET", path: "/prueba/sin-clase" })
      .handler(() => ({ ok: true }));
    const servidor = express().use(montarRouter({ sinClase }));

    expect(
      (await request(servidor).get("/api/v1/prueba/sin-clase").set(bearer(escritura))).status
    ).toBe(403);
  });

  it("una ruta de Express que no declara clase es `nunca`", async () => {
    const servidor = express();
    servidor.use("/api/v1/prueba", authenticate);
    servidor.get(
      "/api/v1/prueba/sin-clase",
      authorize({ roles: ["developer"], acceso: "soloRol" }),
      (_req, res) => {
        res.json({ ok: true });
      }
    );

    const res = await request(servidor).get("/api/v1/prueba/sin-clase").set(bearer(escritura));
    expect(res.status).toBe(403);
    expect(res.body.message).toBe(FUERA_DEL_ALCANCE);
  });

  it("el cruce, entero", () => {
    expect(alcanceDe({ agente: ["lectura"] })).toBe("lectura");
    expect(alcanceDe({ agente: ["escritura"] })).toBe("escritura");
    expect(alcanceDe({ agente: ["otra"] })).toBeNull();
    expect(alcanceDe({})).toBeNull();
    expect(alcanceDe(null)).toBeNull();
    expect(rolPermite("developer", "escritura")).toBe(true);
    expect(rolPermite("buyer", "lectura")).toBe(true);
    expect(rolPermite("buyer", "escritura")).toBe(false);
    expect(rolPermite("admin", "lectura")).toBe(false);
  });
});

describe("el canal del audit", () => {
  it("el agente deja `agente` y su token; la web, `web` y nada más", async () => {
    const { tokenId } = await emitir(FIXTURES.activo.email, "para-el-audit", "escritura").then(
      async (e) => {
        const res = await request(app)
          .patch("/api/v1/profile")
          .set(bearer(e.token))
          .send({ fullName: "Dev Test" });
        expect(res.status).toBe(200);
        return e;
      }
    );
    const delAgente = await ultimoAudit("UPDATE_PROFILE", devId);
    expect(delAgente.canal).toBe("agente");
    expect(JSON.parse(delAgente.metadataJson as string).agente).toEqual({
      tokenId,
      nombre: "para-el-audit"
    });

    const web = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password })
    ).body.token as string;
    await request(app).patch("/api/v1/profile").set(bearer(web)).send({ fullName: "Dev Test" });
    const deLaWeb = await ultimoAudit("UPDATE_PROFILE", devId);
    expect(deLaWeb.canal).toBe("web");
    expect(deLaWeb.metadataJson ?? "").not.toContain("agente");
  });

  it("sobrevive a la subida de archivos (Multer)", async () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from(createId())
    ]);
    const res = await request(app)
      .put(`/api/v1/developer/projects/${projectId}/cover`)
      .set(bearer(escritura))
      .attach("file", png, { filename: "portada.png", contentType: "image/png" });
    expect(res.status).toBe(200);

    const filas = await db
      .selectFrom("AuditLog")
      .select("canal")
      .where("actorUserId", "=", devId)
      .where("action", "=", "UPDATE_PROJECT_COVER")
      .orderBy("createdAt", "desc")
      .limit(1)
      .execute();
    expect(filas.map((f) => f.canal)).toEqual(["agente"]);
  });

  it("no sube evidencia: la firma es de una persona con su passkey (D-112)", async () => {
    const stage = await crearStageMinteado({
      projectId,
      name: "Stage del token de agente",
      sequenceOrder: 8_000_000 + Math.floor(Math.random() * 100_000),
      actorUserId: devId
    });
    const res = await request(app)
      .post(`/api/v1/developer/projects/${projectId}/stages/${stage.id}/evidence`)
      .set(bearer(escritura))
      .field("evidenceType", "document")
      .field("category", "avance")
      .attach("file", Buffer.from(`%PDF-1.4\nagente ${createId()}\n%%EOF\n`), {
        filename: "a.pdf",
        contentType: "application/pdf"
      });
    expect(res.status).toBe(403);
  });

  it("por oRPC también", async () => {
    const audita = procedimiento({ roles: ["developer"], acceso: "soloRol" })
      .meta({ agente: "libre" })
      .route({ method: "POST", path: "/prueba/audita" })
      .handler(async ({ context }) => {
        await audit(db, {
          actorUserId: context.usuario?.id as string,
          action: "UPDATE_PROFILE",
          entityType: "User",
          entityId: "por-orpc"
        }).execute();
        return { ok: true };
      });
    const servidor = express().use(express.json()).use(montarRouter({ audita }));

    expect(
      (await request(servidor).post("/api/v1/prueba/audita").set(bearer(escritura))).status
    ).toBe(200);
    expect((await ultimoAudit("UPDATE_PROFILE", "por-orpc")).canal).toBe("agente");
  });

  it("a través de un caso de Effect, sin cruzarse con la request de la web que corre a la vez", async () => {
    // Las dos fibras ceden a la vez antes de auditar: cada una tiene que volver con su canal.
    let llegaron = 0;
    let soltar: () => void = () => {};
    const ambas = new Promise<void>((r) => {
      soltar = r;
    });
    const audita = procedimiento({ roles: ["developer"], acceso: "soloRol" })
      .meta({ agente: "libre" })
      .route({ method: "POST", path: "/prueba/audita-con-effect" })
      .input(z.object({ entityId: z.string() }))
      .handler(({ context, input }) =>
        correr(
          Effect.gen(function* () {
            if (++llegaron === 2) soltar();
            yield* Effect.promise(() => ambas);
            yield* Effect.yieldNow;
            yield* (yield* Audit).registrar({
              actorUserId: context.usuario!.id,
              action: "UPDATE_PROFILE",
              entityType: "User",
              entityId: input.entityId
            });
            return { ok: true };
          })
        )
      );
    const servidor = express().use(express.json()).use(montarRouter({ audita }));
    const web = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password })
    ).body.token as string;
    const pedir = (token: string, entityId: string) =>
      request(servidor)
        .post("/api/v1/prueba/audita-con-effect")
        .set(bearer(token))
        .send({ entityId });

    const respuestas = await Promise.all([
      pedir(escritura, "effect-agente"),
      pedir(web, "effect-web")
    ]);

    expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
    expect((await ultimoAudit("UPDATE_PROFILE", "effect-agente")).canal).toBe("agente");
    expect((await ultimoAudit("UPDATE_PROFILE", "effect-web")).canal).toBe("web");
  });

  it("ningún audit se escribe por fuera de platform/audit.ts, que es el que pone el canal", () => {
    const src = path.join(import.meta.dirname, "../src");
    const aMano = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => f.endsWith(".ts") && f !== path.join("platform", "audit.ts"))
      .filter((f) => readFileSync(path.join(src, f), "utf8").includes('insertInto("AuditLog")'));
    expect(aMano).toEqual([]);
  });
});

describe("el comando", () => {
  it("emite, lista sin el hash, revoca, y si no entiende muestra el uso", async () => {
    const salida = await agenteToken(["emitir", FIXTURES.activo.email, "desde-cli", "lectura"]);
    const [linea, , token] = salida.split("\n");
    expect(linea).toMatch(/^Token de lectura "desde-cli" \(.+\), vence \d{4}-/);
    expect(token).toMatch(/^pnx_/);
    expect(salida).not.toContain(FIXTURES.activo.email);

    const listados = await listar(FIXTURES.activo.email);
    const este = listados.find((t) => t.nombre === "desde-cli");
    expect(este).toMatchObject({ alcance: "lectura", activo: true, inicio: token?.slice(0, 6) });
    expect(JSON.stringify(listados)).not.toContain(token);
    expect(await agenteToken(["listar", FIXTURES.activo.email])).toContain("desde-cli");

    const id = este?.tokenId as string;
    expect(await agenteToken(["revocar", id])).toBe(`Token ${id} revocado.`);
    expect(await agenteToken(["revocar", id])).toBe(`El token ${id} ya estaba revocado.`);

    await db.updateTable("ApiKey").set({ permissions: null }).where("id", "=", id).execute();
    expect((await listar(FIXTURES.activo.email)).find((t) => t.tokenId === id)?.alcance).toBeNull();

    const imprimir = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await main(["listar", FIXTURES.ajeno.email]);
    expect(imprimir).toHaveBeenCalledWith("Sin tokens.");
    imprimir.mockRestore();
    await expect(listar("nadie@test.local")).rejects.toThrow("No hay un usuario con ese email.");

    for (const malo of [[], ["emitir", "a", "b", "todo"], ["revocar"], ["listar"], ["otra"]]) {
      await expect(agenteToken(malo)).rejects.toThrow("Uso:");
    }
  });
});
