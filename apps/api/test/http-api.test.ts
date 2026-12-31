import { Esquemas, ReglaDeAcceso } from "@plataforma/shared/http-api";
import { Cause, Context, Effect, Exit, Option } from "effect";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { sembrarUnidadVendida } from "../src/db/fixtures.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import type { Sesion } from "../src/middlewares/auth.js";
import * as casos from "../src/modules/dossier/casos.js";
import {
  claseDe,
  type EntradaDelGuard,
  guardar,
  LIMITE_DEL_CUERPO,
  reglaDe,
  rutasDelHttpApi,
  type SesionDelPedido,
  servirPublico
} from "../src/platform/http-api.js";
import { FIXTURES } from "./global-setup.js";
import { correrCaso } from "./helpers/caso.js";
import { usuarioConSesion } from "./helpers/sesion.js";

let notario: string;
let investor: string;
let dossierId: string;

beforeAll(async () => {
  notario = (await usuarioConSesion("notary", "http-api")).token;
  investor = (await usuarioConSesion("buyer", "http-api")).token;
  const proyecto = await db
    .selectFrom("Project")
    .select("id")
    .where("slug", "=", FIXTURES.proyecto.slug)
    .executeTakeFirstOrThrow();
  const comprador = await db
    .selectFrom("User")
    .select("id")
    .where("email", "=", FIXTURES.investor.email)
    .executeTakeFirstOrThrow();
  const { unitId } = await sembrarUnidadVendida(db, {
    projectId: proyecto.id,
    investorId: comprador.id,
    unitReference: `HTTP-API-${createId()}`,
    floor: 1,
    sizeM2: 40,
    priceMinorUnits: 5_000_000,
    currency: "USD"
  });
  dossierId = (
    await db
      .selectFrom("Dossier")
      .select("id")
      .where("unitId", "=", unitId)
      .executeTakeFirstOrThrow()
  ).id;
});

afterAll(async () => {
  await db.destroy();
});

const pedir = (path: string, token?: string) => {
  const r = request(app).get(path);
  return token ? r.set("Authorization", `Bearer ${token}`) : r;
};

// Los cuerpos que mandaba oRPC para esta ruta, medidos antes de mudarla (E3): la vara es literal.
describe("GET /notary/dossiers/:id, servido por el HttpApi", () => {
  it("sin sesión es el mismo 401", async () => {
    const res = await pedir(`/api/v1/notary/dossiers/${createId()}`);
    expect(res.status).toBe(401);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body).toEqual({
      defined: false,
      code: "UNAUTHORIZED",
      status: 401,
      message: "Missing or invalid token"
    });
  });

  it("con un token que no es una sesión, el mismo 401 con su mensaje", async () => {
    const res = await pedir(`/api/v1/notary/dossiers/${createId()}`, "no-es-un-token");
    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid token");
  });

  it("un rol que no es notary es el mismo 403, antes que el 400 del id", async () => {
    const res = await pedir("/api/v1/notary/dossiers/NO-VALE", investor);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      defined: false,
      code: "FORBIDDEN",
      status: 403,
      message: "Forbidden"
    });
  });

  it("un id mal formado es el 400 de oRPC, con el mensaje del schema en data.issues", async () => {
    const res = await pedir("/api/v1/notary/dossiers/NO-VALE", notario);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      defined: false,
      code: "BAD_REQUEST",
      status: 400,
      message: "Input validation failed"
    });
    expect(res.body.data.issues).toEqual([
      { path: ["id"], message: "No tiene forma de id válido" }
    ]);
  });

  it("un dossier que no existe es el 404 que declara el contrato", async () => {
    const res = await pedir(`/api/v1/notary/dossiers/${createId()}`, notario);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      defined: true,
      code: "NOT_FOUND",
      status: 404,
      message: "Dossier not found"
    });
  });

  it("el dossier sale con la forma de oRPC: lo mismo que el caso, con las fechas en ISO", async () => {
    const res = await pedir(`/api/v1/notary/dossiers/${dossierId}`, notario);
    const delCaso = await correrCaso(casos.leerPorId(dossierId));

    expect(res.status).toBe(200);
    expect({ ...res.body, compiledAt: null }).toEqual({
      ...JSON.parse(JSON.stringify(delCaso)),
      compiledAt: null
    });
    expect(res.body.compiledAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });

  it("la cola, estática, le gana al `/:id`; y lo que no es del HttpApi sigue de largo", async () => {
    const cola = await pedir("/api/v1/notary/dossiers/pending", notario);
    expect(cola.status).toBe(200);
    expect(Array.isArray(cola.body)).toBe(true);
    expect((await pedir("/api/v1/no-existe", notario)).status).toBe(404);
  });

  it("un query que no decodifica es el mismo 400, con el issue en su clave", async () => {
    const res = await pedir("/api/v1/notary/signatures?limit=0", notario);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ defined: false, code: "BAD_REQUEST", status: 400 });
    expect(res.body.data.issues).toEqual([{ path: ["limit"], message: expect.any(String) }]);
  });

  it("sin `limit` la página es de 20, como en oRPC", async () => {
    const res = await pedir("/api/v1/notary/signatures", notario);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: expect.any(Array),
      nextCursor: expect.toBeOneOf([null, expect.any(String)])
    });
    expect(res.body.items.length).toBeLessThanOrEqual(20);
  });
});

// El HttpApi va antes que `express.json()` (E4): el límite del cuerpo y el JSON roto son suyos.
describe("un cuerpo en el HttpApi", () => {
  const rechazar = (cuerpo: string, headers: Record<string, string> = {}) =>
    request(app)
      .post(`/api/v1/notary/dossiers/${dossierId}/reject`)
      .set("Authorization", `Bearer ${notario}`)
      .set("Content-Type", "application/json")
      .set(headers)
      .send(cuerpo);

  it("pasado el límite de `express.json()`, el mismo 413 de Express", async () => {
    const res = await rechazar(JSON.stringify({ note: "x".repeat(LIMITE_DEL_CUERPO) }));
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ message: "request entity too large" });
  });

  it("un JSON roto es un 400, con la forma de oRPC", async () => {
    const res = await rechazar("{ no es json");
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "BAD_REQUEST", message: "Input validation failed" });
    expect(res.body.data.issues).toEqual([{ path: [], message: "Expected a valid JSON body" }]);
  });

  it("un cuerpo que no cumple el schema es el 400 con el issue en su clave", async () => {
    const res = await rechazar(JSON.stringify({ note: "", masterHash: "a".repeat(64) }));
    expect(res.status).toBe(400);
    expect(res.body.data.issues).toEqual([expect.objectContaining({ path: ["note"] })]);
  });
});

describe("las rutas del HttpApi, como dato", () => {
  it("declaran su regla y su clase de agente", () => {
    const SOLO_NOTARY = { roles: ["admin", "notary"], acceso: "soloRol" };
    const LO_SUYO = {
      roles: ["admin", "notary"],
      acceso: { scopeEnQuery: "Dossier.signedById = usuario" }
    };
    const DUEÑO = { roles: ["admin", "buyer"], acceso: { dueño: { via: "Unit", param: "id" } } };
    const SOLO_ADMIN = { roles: ["admin"], acceso: "soloRol" };
    const PERFIL = {
      roles: ["admin", "developer", "buyer", "verifier", "notary"],
      acceso: { scopeEnQuery: "User.id = usuario" }
    };
    const PASSKEYS = { ...PERFIL, acceso: { scopeEnQuery: "Passkey.userId = usuario" } };
    const NOTIFICACIONES = {
      ...PERFIL,
      acceso: { scopeEnQuery: "Notification.userId = usuario" }
    };
    const MIEMBRO_DE = (via: "Stage" | "Evidence") => ({
      ...PERFIL,
      acceso: { proyecto: { via, param: "id" }, membresias: ["developer", "buyer", "verifier"] }
    });
    const SUS_PROYECTOS = {
      ...PERFIL,
      acceso: { scopeEnQuery: "projectScope(cualquier membresía)" }
    };
    const MIEMBRO = {
      ...PERFIL,
      acceso: { proyecto: { param: "id" }, membresias: ["developer", "buyer", "verifier"] }
    };
    const SU_WALLET = {
      roles: ["developer", "buyer", "notary", "verifier"],
      acceso: { scopeEnQuery: "Wallet.userId = usuario" }
    };
    const SOLO_EL_NOTARIO = { roles: ["notary"], acceso: "soloRol" };
    const DEVELOPERS = { roles: ["admin", "developer"], acceso: "soloRol" };
    const delDeveloper = (acceso: object) => ({ ...DEVELOPERS, acceso });
    const SUS_PROYECTOS_DEV = delDeveloper({ scopeEnQuery: "projectScope(developer)" });
    const DEL_PROYECTO_DEV = delDeveloper({
      proyecto: { param: "id" },
      membresias: ["developer"]
    });
    const SU_DOCUMENTO = delDeveloper({
      proyecto: { via: "Evidence", param: "evidenceId", en: "body", nombre: "Document" },
      membresias: ["developer"]
    });
    const SU_CONTRATO_DEV = delDeveloper({
      proyecto: { via: "Contract", param: "id" },
      membresias: ["developer"]
    });
    const SU_HISTORIAL = delDeveloper({ scopeEnQuery: "auditScope(developer)" });
    const TODO_LO_SUYO = delDeveloper({ scopeEnQuery: "projectScope(cualquier membresía)" });
    const REINTENTO = { ...MIEMBRO, roles: ["admin"] };
    const SU_DEVELOPER = {
      roles: ["admin", "developer"],
      acceso: { proyecto: { via: "Stage", param: "id" }, membresias: ["developer"] }
    };
    const delCertifier = (acceso: object) => ({ roles: ["admin", "verifier"], acceso });
    const DE_SUS_PROYECTOS = delCertifier({
      scopeEnQuery: "projectScope(cualquier membresía)"
    });
    const SU_CERTIFIER = delCertifier({
      proyecto: { via: "Stage", param: "id" },
      membresias: ["verifier"]
    });
    const LO_QUE_CERTIFICO = delCertifier({ scopeEnQuery: "Stage.certifiedById = usuario" });
    const SUS_INVITACIONES = delCertifier({
      scopeEnQuery: "CertifierInvitation.certifierId = usuario"
    });
    const SU_INVITACION = delCertifier({ dueño: { via: "CertifierInvitation", param: "id" } });
    expect(rutasDelHttpApi().map(({ idempotente: _, ...ruta }) => ruta)).toEqual(
      (
        [
          {
            metodo: "POST",
            path: "/api/v1/auth/login",
            regla: { sinSesion: true },
            clase: "nunca"
          },
          { metodo: "GET", path: "/api/v1/auth/me", regla: PERFIL, clase: "lectura" }
        ] as unknown[]
      ).concat(
        [
          ["/api/v1/notary/kpis", LO_SUYO],
          ["/api/v1/notary/dossiers/pending", SOLO_NOTARY],
          ["/api/v1/notary/dossiers/:id", SOLO_NOTARY],
          ["/api/v1/notary/signatures", LO_SUYO],
          ["/api/v1/investor/units/:id/dossier", DUEÑO]
        ]
          .map(([path, regla]) => ({ metodo: "GET", path, regla, clase: "lectura" }))
          .concat(
            [
              ["POST", "/api/v1/notary/dossiers/:id/sign", SOLO_NOTARY] as const,
              ["POST", "/api/v1/notary/dossiers/:id/reject", SOLO_NOTARY] as const,
              ["GET", "/api/v1/notary/dossiers/:id/sections", SOLO_NOTARY] as const,
              ["POST", "/api/v1/notary/dossiers/:id/sections", SOLO_EL_NOTARIO] as const,
              ["POST", "/api/v1/investor/units/:id/dossier/share", DUEÑO] as const
            ].map(([metodo, path, regla]) => ({ metodo, path, regla, clase: "nunca" }))
          )
          .concat([
            {
              metodo: "GET",
              path: "/api/v1/investor/units/:id/dossier/export.pdf",
              regla: DUEÑO,
              clase: "lectura"
            },
            {
              metodo: "GET",
              path: "/api/v1/public/dossier/:shareToken",
              regla: { sinSesion: true },
              clase: "nunca"
            }
          ] as never[])
          .concat([
            { metodo: "GET", path: "/api/v1/profile", regla: PERFIL, clase: "lectura" },
            { metodo: "PATCH", path: "/api/v1/profile", regla: PERFIL, clase: "libre" },
            {
              metodo: "PATCH",
              path: "/api/v1/profile/notifications",
              regla: PERFIL,
              clase: "libre"
            }
          ])
          .concat(
            (
              [
                ["GET", "/api/v1/users"],
                ["POST", "/api/v1/users"],
                ["GET", "/api/v1/users/:id"],
                ["PATCH", "/api/v1/users/:id"],
                ["DELETE", "/api/v1/users/:id"]
              ] as const
            ).map(([metodo, path]) => ({ metodo, path, regla: SOLO_ADMIN, clase: "nunca" }))
          )
          .concat(
            (
              [
                ["GET", "/api/v1/passkeys"],
                ["POST", "/api/v1/passkeys/registration-options"],
                ["POST", "/api/v1/passkeys"],
                ["DELETE", "/api/v1/passkeys/:id"]
              ] as const
            ).map(([metodo, path]) => ({ metodo, path, regla: PASSKEYS, clase: "nunca" }))
          )
          .concat(
            (
              [
                ["GET", "/api/v1/wallets"],
                ["POST", "/api/v1/wallets/challenge"],
                ["POST", "/api/v1/wallets"],
                ["DELETE", "/api/v1/wallets/:id"]
              ] as const
            ).map(([metodo, path]) => ({ metodo, path, regla: SU_WALLET, clase: "nunca" }))
          )
          .concat([
            {
              metodo: "POST",
              path: "/api/v1/investor/units/:id/opens",
              regla: DUEÑO,
              clase: "nunca"
            },
            {
              metodo: "POST",
              path: "/api/v1/stages/:id/opens",
              regla: MIEMBRO_DE("Stage"),
              clase: "nunca"
            },
            {
              metodo: "POST",
              path: "/api/v1/evidence/:id/opens",
              regla: MIEMBRO_DE("Evidence"),
              clase: "nunca"
            },
            {
              metodo: "POST",
              path: "/api/v1/investor/surveys/:token/respond",
              regla: { sinSesion: true },
              clase: "nunca"
            },
            {
              metodo: "GET",
              path: "/api/v1/admin/nps",
              regla: SOLO_ADMIN,
              clase: "nunca"
            },
            ...["document-completeness", "pilot-metrics"].map((m) => ({
              metodo: "GET",
              path: `/api/v1/admin/${m}`,
              regla: SOLO_ADMIN,
              clase: "nunca"
            })),
            {
              metodo: "GET",
              path: "/api/v1/notifications/unread-count",
              regla: NOTIFICACIONES,
              clase: "lectura"
            },
            {
              metodo: "PATCH",
              path: "/api/v1/notifications/:id/read",
              regla: NOTIFICACIONES,
              clase: "libre"
            },
            {
              metodo: "GET",
              path: "/api/v1/investor/notifications",
              regla: { ...NOTIFICACIONES, roles: ["admin", "buyer"] },
              clase: "lectura"
            },
            ...["audit-logs", "audit-logs/telemetry/reservation-to-escrow"].map((path) => ({
              metodo: "GET",
              path: `/api/v1/${path}`,
              regla: SOLO_ADMIN,
              clase: "nunca"
            })),
            {
              metodo: "POST",
              path: "/api/v1/disputes",
              regla: {
                roles: ["developer", "buyer"],
                acceso: {
                  proyecto: { via: "Stage", param: "stageId", en: "body" },
                  membresias: ["developer", "buyer"]
                }
              },
              clase: "nunca"
            },
            {
              metodo: "GET",
              path: "/api/v1/disputes",
              regla: {
                roles: ["admin", "developer", "verifier"],
                acceso: {
                  proyecto: { param: "projectId", en: "query" },
                  membresias: ["developer", "verifier"]
                }
              },
              clase: "lectura"
            },
            {
              metodo: "POST",
              path: "/api/v1/disputes/:id/resolve",
              regla: {
                roles: ["admin", "verifier"],
                acceso: { proyecto: { via: "Dispute", param: "id" }, membresias: ["verifier"] }
              },
              clase: "nunca"
            },
            {
              metodo: "GET",
              path: "/api/v1/evidence/:id",
              regla: {
                roles: [...Esquemas.ROLES],
                acceso: {
                  proyecto: { via: "Evidence", param: "id" },
                  membresias: ["developer", "buyer", "verifier"]
                }
              },
              clase: "lectura"
            },
            {
              metodo: "GET",
              path: "/api/v1/evidence/:id/download",
              regla: {
                roles: [...Esquemas.ROLES],
                acceso: {
                  proyecto: { via: "Evidence", param: "id" },
                  membresias: ["developer", "buyer", "verifier"]
                }
              },
              clase: "lectura"
            },
            {
              metodo: "PATCH",
              path: "/api/v1/evidence/:id",
              regla: {
                roles: ["admin", "developer"],
                acceso: { proyecto: { via: "Evidence", param: "id" }, membresias: ["developer"] }
              },
              clase: "nunca"
            },
            {
              metodo: "POST",
              path: "/api/v1/evidence/reconcile",
              regla: { roles: ["admin"], acceso: "soloRol" },
              clase: "nunca"
            },
            {
              metodo: "POST",
              path: "/api/v1/evidence/:id/anchor",
              regla: {
                roles: ["admin"],
                acceso: {
                  proyecto: { via: "Evidence", param: "id" },
                  membresias: ["developer", "buyer", "verifier"]
                }
              },
              clase: "nunca"
            },
            {
              metodo: "DELETE",
              path: "/api/v1/evidence/:id",
              regla: { roles: ["admin"], acceso: "soloRol" },
              clase: "nunca"
            },
            {
              metodo: "GET",
              path: "/api/v1/evidence/:bundleId/proof/:fileHash",
              regla: {
                roles: [...Esquemas.ROLES],
                acceso: {
                  proyecto: { via: "EvidenceBundle", param: "bundleId" },
                  membresias: ["developer", "buyer", "verifier"]
                }
              },
              clase: "lectura"
            },
            {
              metodo: "GET",
              path: "/api/v1/evidence/:bundleId/files",
              regla: {
                roles: [...Esquemas.ROLES],
                acceso: {
                  proyecto: { via: "EvidenceBundle", param: "bundleId" },
                  membresias: ["developer", "buyer", "verifier"]
                }
              },
              clase: "lectura"
            },
            {
              metodo: "POST",
              path: "/api/v1/developer/projects/:id/stages/:stageId/evidence",
              regla: {
                roles: ["admin", "developer"],
                acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
              },
              clase: "nunca"
            }
          ] as never[])
          .concat(
            [
              ["GET", "/api/v1/stages/:id", MIEMBRO_DE("Stage"), "lectura"],
              ["PATCH", "/api/v1/stages/:id", SU_DEVELOPER, "libre"],
              ["PATCH", "/api/v1/stages/:id/state", SU_DEVELOPER, "ancla"],
              ["GET", "/api/v1/certifier/kpis", DE_SUS_PROYECTOS, "lectura"],
              ["GET", "/api/v1/certifier/assignments", DE_SUS_PROYECTOS, "lectura"],
              ["GET", "/api/v1/certifier/stages/:id", SU_CERTIFIER, "lectura"],
              ["POST", "/api/v1/certifier/stages/:id/certify", SU_CERTIFIER, "nunca"],
              ["POST", "/api/v1/certifier/stages/:id/observe", SU_CERTIFIER, "nunca"],
              ["GET", "/api/v1/certifier/certificates", LO_QUE_CERTIFICO, "lectura"],
              ["GET", "/api/v1/certifier/invitations", SUS_INVITACIONES, "lectura"],
              ["POST", "/api/v1/certifier/invitations/:id/accept", SU_INVITACION, "nunca"],
              ["POST", "/api/v1/certifier/invitations/:id/decline", SU_INVITACION, "nunca"],
              ["GET", "/api/v1/projects", SUS_PROYECTOS, "lectura"],
              ["POST", "/api/v1/projects", SOLO_ADMIN, "nunca"],
              ["GET", "/api/v1/projects/:id", MIEMBRO, "lectura"],
              ["PATCH", "/api/v1/projects/:id", SOLO_ADMIN, "nunca"],
              ["DELETE", "/api/v1/projects/:id", SOLO_ADMIN, "nunca"],
              ["GET", "/api/v1/projects/:id/members", MIEMBRO, "lectura"],
              ["POST", "/api/v1/projects/:id/members", SOLO_ADMIN, "nunca"],
              ["POST", "/api/v1/projects/:id/certifier-invitations", SOLO_ADMIN, "nunca"],
              ["GET", "/api/v1/projects/:id/certifier-invitations", SOLO_ADMIN, "nunca"],
              ["GET", "/api/v1/projects/:id/documents", MIEMBRO, "lectura"],
              ["GET", "/api/v1/projects/:id/building-schematic", MIEMBRO, "lectura"],
              ["GET", "/api/v1/projects/:id/developer", MIEMBRO, "lectura"],
              ["GET", "/api/v1/projects/:id/stages", MIEMBRO, "lectura"],
              ["GET", "/api/v1/projects/:id/stages/:stageId", MIEMBRO, "lectura"],
              ["POST", "/api/v1/projects/:id/stages/:stageId/retry-anchor", REINTENTO, "nunca"],
              ["GET", "/api/v1/developer/projects", SUS_PROYECTOS_DEV, "lectura"],
              ["POST", "/api/v1/developer/projects", DEVELOPERS, "ancla"],
              ["GET", "/api/v1/developer/projects/:id", DEL_PROYECTO_DEV, "lectura"],
              ["GET", "/api/v1/developer/progress", SUS_PROYECTOS_DEV, "lectura"],
              ["GET", "/api/v1/developer/documents", SUS_PROYECTOS_DEV, "lectura"],
              ["POST", "/api/v1/developer/documents", SU_DOCUMENTO, "ancla"],
              ["GET", "/api/v1/developer/audit-log", SU_HISTORIAL, "lectura"],
              ["GET", "/api/v1/developer/kpis", TODO_LO_SUYO, "lectura"],
              ["GET", "/api/v1/developer/geocode", DEVELOPERS, "lectura"],
              ["PUT", "/api/v1/developer/projects/:id/cover", DEL_PROYECTO_DEV, "libre"],
              ["GET", "/api/v1/public/projects/:id/cover", { sinSesion: true }, "nunca"],
              ["PUT", "/api/v1/developer/contracts/:id/document", SU_CONTRATO_DEV, "nunca"],
              [
                "GET",
                "/api/v1/contracts/:id/document",
                {
                  roles: ["admin", "developer", "buyer"],
                  acceso: {
                    alguna: [SU_CONTRATO_DEV.acceso, { dueño: { via: "Contract", param: "id" } }]
                  }
                },
                "nunca"
              ],
              [
                "GET",
                "/api/v1/notary/contracts/:id/document",
                { roles: ["admin", "notary"], acceso: "soloRol" },
                "nunca"
              ],
              [
                "POST",
                "/api/v1/investor/contracts/:id/document/confirm",
                { roles: ["buyer"], acceso: { dueño: { via: "Contract", param: "id" } } },
                "nunca"
              ]
            ].map(([metodo, path, regla, clase]) => ({ metodo, path, regla, clase })) as never[]
          )
      )
    );
  });

  it("un endpoint sin regla no se sirve, y sin clase es `nunca`", () => {
    expect(() => reglaDe(Context.empty())).toThrow("endpoint without guard");
    expect(claseDe(Context.empty())).toBe("nunca");
  });
});

describe("guardar: el guard de un endpoint, sin HTTP", () => {
  const SOLO_NOTARY = { roles: ["admin", "notary"], acceso: "soloRol" } as const;
  const sesionDe = (role: "notary" | "developer", agente?: Sesion["agente"]): Sesion => ({
    usuario: { id: createId(), email: "x@example.com", role },
    ...(agente && { agente })
  });
  // Sin nada que leer, y con un cuerpo que rompe si alguien lo pide.
  const VACIA: EntradaDelGuard = { params: {}, query: {}, cuerpo: Effect.die("leyó el cuerpo") };
  const correrGuard = (
    regla: Parameters<typeof guardar>[0],
    sesion: SesionDelPedido | undefined,
    entrada: Partial<EntradaDelGuard> = {}
  ) => Effect.runPromiseExit(guardar(regla, "lectura", sesion, { ...VACIA, ...entrada }));
  const errorDe = async (exit: Promise<Exit.Exit<unknown, unknown>>) => {
    const resultado = await exit;
    if (Exit.isSuccess(resultado)) throw new Error("pasó el guard");
    return resultado.cause;
  };

  it("pasa con el usuario de la sesión", async () => {
    const sesion = sesionDe("notary");
    const exit = await correrGuard({ roles: [...SOLO_NOTARY.roles], acceso: "soloRol" }, sesion);
    expect(exit).toEqual(Exit.succeed({ id: sesion.usuario.id, role: "notary" }));
  });

  it("sin sesión en el pedido, 401", async () => {
    const causa = await errorDe(
      correrGuard({ roles: [...SOLO_NOTARY.roles], acceso: "soloRol" }, undefined)
    );
    expect(String(causa)).toContain("Missing or invalid token");
  });

  it("un token de lectura no entra a una ruta de otra clase", async () => {
    const sesion = sesionDe("notary", { tokenId: "t", nombre: "n", alcance: "lectura" });
    const exit = await Effect.runPromiseExit(
      guardar({ roles: [...SOLO_NOTARY.roles], acceso: "soloRol" }, "libre", sesion, VACIA)
    );
    expect(Exit.isFailure(exit) && String(exit.cause)).toContain("scope does not allow");
  });

  it("una ruta pública detrás de la autorización es un defecto", async () => {
    const causa = await errorDe(correrGuard({ sinSesion: true }, sesionDe("notary")));
    expect(String(causa)).toContain("public endpoint behind auth");
  });

  it("y una con guard servida como pública, también", async () => {
    const endpoint = {
      annotations: Context.make(ReglaDeAcceso, { roles: ["admin"], acceso: "soloRol" })
    } as { annotations: Context.Context<never> };
    const causa = await errorDe(
      Effect.runPromiseExit(servirPublico(Effect.succeed("respuesta"), { endpoint }))
    );
    expect(String(causa)).toContain("endpoint with a guard served as public");
  });

  it("un recurso que no existe es el 404 del guard, y un param que falta, su 400", async () => {
    const regla = {
      roles: ["developer" as const],
      acceso: {
        proyecto: { via: "Stage" as const, param: "id" },
        membresias: ["developer" as const]
      }
    };
    const noExiste = await errorDe(
      correrGuard(regla, sesionDe("developer"), { params: { id: createId() } })
    );
    expect(Cause.findErrorOption(noExiste)).toEqual(
      Option.some(expect.objectContaining({ _tag: "NoEncontradoPorElGuard" }))
    );
    const sinParam = await errorDe(correrGuard(regla, sesionDe("developer")));
    expect(String(sinParam)).toContain('Missing or invalid "id"');
  });

  describe("una regla que lee el cuerpo", () => {
    const regla = {
      roles: ["developer" as const],
      acceso: {
        proyecto: { via: "Stage" as const, param: "stageId", en: "body" as const },
        membresias: ["developer" as const]
      }
    };

    it("lo lee: una etapa que no existe es el 404 del guard", async () => {
      const cuerpo = Effect.succeed({ stageId: createId() });
      const causa = await errorDe(correrGuard(regla, sesionDe("developer"), { cuerpo }));
      expect(Cause.findErrorOption(causa)).toEqual(
        Option.some(expect.objectContaining({ _tag: "NoEncontradoPorElGuard" }))
      );
    });

    it("un cuerpo que no es un objeto, o sin ese campo como texto, es 400", async () => {
      for (const valor of [undefined, null, "texto", [], {}, { stageId: 7 }, { stageId: "" }]) {
        const cuerpo = Effect.succeed(valor);
        const causa = await errorDe(correrGuard(regla, sesionDe("developer"), { cuerpo }));
        expect(String(causa)).toContain('Missing or invalid "stageId"');
      }
    });

    it("sin sesión no lo lee", async () => {
      const causa = await errorDe(correrGuard(regla, undefined));
      expect(String(causa)).toContain("Missing or invalid token");
    });

    it("dentro de un `alguna`, también lo lee", async () => {
      const alguna = {
        ...regla,
        acceso: { alguna: [regla.acceso, "soloRol"] as [typeof regla.acceso, "soloRol"] }
      };
      const cuerpo = Effect.succeed({ stageId: createId() });
      expect(Exit.isSuccess(await correrGuard(alguna, sesionDe("developer"), { cuerpo }))).toBe(
        true
      );
    });
  });

  it("una regla que lee el query: sin el filtro, o repetido, es 400", async () => {
    const regla = {
      roles: ["developer" as const],
      acceso: {
        proyecto: { param: "projectId", en: "query" as const },
        membresias: ["developer" as const]
      }
    };
    for (const query of [{}, { projectId: [createId(), createId()] }]) {
      const causa = await errorDe(correrGuard(regla, sesionDe("developer"), { query }));
      expect(String(causa)).toContain('Missing or invalid "projectId"');
    }
    const ajeno = { projectId: createId() };
    const causa = await errorDe(correrGuard(regla, sesionDe("developer"), { query: ajeno }));
    expect(String(causa)).toContain("Forbidden");
  });
});
