import { SIMULATED_OPERATOR_KEY_HASH } from "@plataforma/cardano";
import { DEFAULT_STAGE_CATALOG, refToHex } from "@plataforma/shared";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { sembrarMembresias } from "../src/db/fixtures.js";
import { agregadosDeProyectos } from "../src/domain/project-aggregates.js";
import { anchorPort } from "../src/lib/anchor.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

const otra = { keys: ["ab".repeat(28)], threshold: 1 };

let token: string;

beforeAll(async () => {
  token = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password })
  ).body.token;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await db.destroy();
});

let n = 0;
const alta = (stages?: unknown[]) =>
  request(app)
    .post("/api/v1/developer/projects")
    .set("Authorization", `Bearer ${token}`)
    .send({
      latitude: -34.6,
      longitude: -58.4,
      name: "Proyecto con política",
      slug: `politica-${Date.now()}-${n++}`,
      ...(stages ? { stages } : {})
    });

/** Diez etapas con estos pesos, y `extra` en la primera. */
const configuradas = (pesos: number[], extra: object = {}) =>
  pesos.map((weightBps, i) => ({ weightBps, ...(i === 0 ? extra : {}) }));

const PESOS = [3000, 1000, 1000, 500, 500, 1000, 1000, 1000, 500, 500];

const politicas = (projectId: string) =>
  db
    .selectFrom("StagePolicy")
    .innerJoin("Stage", "Stage.id", "StagePolicy.stageId")
    .select(["StagePolicy.signers", "StagePolicy.deadline", "Stage.sequenceOrder"])
    .where("Stage.projectId", "=", projectId)
    .orderBy("Stage.sequenceOrder")
    .execute();

describe("POST /developer/projects · el peso de cada etapa (D-112)", () => {
  it("sin configurar, cada etapa nace con el peso del catálogo", async () => {
    const res = await alta();
    expect(res.status).toBe(201);
    expect(res.body.stages.map((s: { weightBps: number }) => s.weightBps)).toEqual(
      DEFAULT_STAGE_CATALOG.map((e) => e.weightBps)
    );
  });

  it("con pesos configurados, se guardan y el avance los pondera", async () => {
    const res = await alta(configuradas(PESOS));
    expect(res.status).toBe(201);
    expect(res.body.stages.map((s: { weightBps: number }) => s.weightBps)).toEqual(PESOS);

    // La primera pesa 3000: completarla es el 30 %, no el 10 % de completadas sobre total.
    // `certifiedAt` lo exige el dominio de `Completed` (0016).
    await db
      .updateTable("Stage")
      .set({ state: "Completed", certifiedAt: new Date() })
      .where("id", "=", res.body.stages[0].id)
      .execute();
    const agregadoDe = await agregadosDeProyectos(
      db.selectFrom("Project").select("id").where("id", "=", res.body.id)
    );
    expect(agregadoDe(res.body.id).progress).toBe(30);
  });

  it.each([
    ["pesos que no suman 10000", configuradas([...PESOS.slice(0, 9), 400])],
    ["nueve etapas en vez de diez", configuradas(PESOS.slice(0, 9))],
    ["un peso en 0", configuradas([0, 4000, ...PESOS.slice(2)])]
  ])("%s: 400", async (_, stages) => {
    const r = await alta(stages);
    expect({ status: r.status, code: r.body.code }).toEqual({ status: 400, code: "BAD_REQUEST" });
  });
});

describe("POST /developer/projects · la política del hilo (D-112)", () => {
  it("sin HILOS_V2, ninguna etapa tiene política: los hilos nacen v1", async () => {
    vi.stubEnv("HILOS_V2", "false");
    const res = await alta();
    expect(res.status).toBe(201);
    expect(await politicas(res.body.id)).toEqual([]);
    const vivo = await anchorPort().findLiveThread(refToHex(res.body.stages[0].id));
    expect(vivo?.datum).not.toHaveProperty("policy");
  });

  it("sin HILOS_V2, configurar firmantes o plazo es 400 STAGE_POLICY_INVALID", async () => {
    vi.stubEnv("HILOS_V2", "false");
    const res = await alta(
      configuradas(Array(10).fill(1000), { deadline: "2027-06-01T00:00:00Z" })
    );
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("STAGE_POLICY_INVALID");
  });

  it("con HILOS_V2, cada etapa nace v2: el datum lleva el operador en los tres conjuntos", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const res = await alta(configuradas(PESOS));
    expect(res.status).toBe(201);

    const filas = await politicas(res.body.id);
    expect(filas).toHaveLength(10);
    expect(filas[0]).toMatchObject({ signers: "{}", deadline: 0 });

    const vivo = await anchorPort().findLiveThread(refToHex(res.body.stages[0].id));
    const delOperador = { keys: [SIMULATED_OPERATOR_KEY_HASH], threshold: 1 };
    expect(vivo?.datum.policy).toEqual({
      start: delOperador,
      review: delOperador,
      fallback: delOperador,
      deadline: 0,
      weightBps: 3000
    });
  });

  it("con HILOS_V2, una etapa v2 avanza por la FSM contra el simulador", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const res = await alta();
    const stageId = res.body.stages[0].id as string;
    const avance = await request(app)
      .patch(`/api/v1/stages/${stageId}/state`)
      .set("Authorization", `Bearer ${token}`)
      .send({ state: "InProgress" });
    expect(avance.status).toBe(200);
    const vivo = await anchorPort().findLiveThread(refToHex(stageId));
    expect(vivo?.datum).toMatchObject({ state: "InProgress", policy: { weightBps: 1000 } });
  });

  it("con HILOS_V2, otra clave arranca y el operador es el respaldo con plazo: se guarda tal cual", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const res = await alta(
      configuradas(Array(10).fill(1000), { start: otra, deadline: "2027-06-01T00:00:00.000Z" })
    );
    expect(res.status).toBe(201);
    const [primera] = await politicas(res.body.id);
    expect(JSON.parse(primera!.signers)).toEqual({ start: otra });
    expect(primera!.deadline).toBe(Date.parse("2027-06-01T00:00:00.000Z"));
  });

  it.each([
    ["otra clave arranca y no hay plazo", { start: otra }],
    [
      "otra clave juzga y el respaldo también es otra",
      { review: otra, fallback: otra, deadline: "2027-06-01T00:00:00Z" }
    ]
  ])("con HILOS_V2, %s: 400 STAGE_POLICY_INVALID (el hilo nacería trabado)", async (_, extra) => {
    vi.stubEnv("HILOS_V2", "true");
    const res = await alta(configuradas(Array(10).fill(1000), extra));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("STAGE_POLICY_INVALID");
  });

  it("con HILOS_V2 y sin operador, una etapa v2 sin configurar nace pero su mint queda Failed", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const puerto = anchorPort() as { operatorKeyHash: string | null };
    const antes = puerto.operatorKeyHash;
    puerto.operatorKeyHash = null;
    try {
      const res = await alta();
      expect(res.status).toBe(201);
      expect(res.body.stages[0].anchor.status).toBe("Failed");
    } finally {
      puerto.operatorKeyHash = antes;
    }
  });

  it("con HILOS_V2 y el anclaje sin operador, configurar firmantes es 400", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const puerto = anchorPort() as { operatorKeyHash: string | null };
    const antes = puerto.operatorKeyHash;
    puerto.operatorKeyHash = null;
    try {
      const res = await alta(configuradas(Array(10).fill(1000), { start: otra }));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("STAGE_POLICY_INVALID");
    } finally {
      puerto.operatorKeyHash = antes;
    }
  });
});

describe("la transición de una etapa v2 antes de su plazo (D-112)", () => {
  const transiciones = (stageId: string) =>
    db
      .selectFrom("OnChainEvent")
      .select("id")
      .where("stageId", "=", stageId)
      .where("eventType", "=", "STAGE_TRANSITION")
      .execute();

  const mover = (stageId: string, state: string, conToken = token) =>
    request(app)
      .patch(`/api/v1/stages/${stageId}/state`)
      .set("Authorization", `Bearer ${conToken}`)
      .send({ state });

  it("si arrancar lo firma otra clave y el plazo no venció: 409, sin escribir nada", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const res = await alta(
      configuradas(Array(10).fill(1000), { start: otra, deadline: "2099-01-01T00:00:00.000Z" })
    );
    const stageId = res.body.stages[0].id as string;

    const avance = await mover(stageId, "InProgress");

    expect(avance.status).toBe(409);
    expect(avance.body.code).toBe("STAGE_POLICY_DEADLINE_NOT_REACHED");
    const stage = await db
      .selectFrom("Stage")
      .select("state")
      .where("id", "=", stageId)
      .executeTakeFirstOrThrow();
    expect(stage.state).toBe("Pending");
    expect(await transiciones(stageId)).toEqual([]);
    expect((await anchorPort().findLiveThread(refToHex(stageId)))?.datum.state).toBe("Pending");
  });

  it("vencido el plazo, el respaldo es el operador y la transición entra y se ancla", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const res = await alta(
      configuradas(Array(10).fill(1000), { start: otra, deadline: "2020-01-01T00:00:00.000Z" })
    );
    const stageId = res.body.stages[0].id as string;

    const avance = await mover(stageId, "InProgress");

    expect(avance.status).toBe(200);
    expect(avance.body.anchor.txid).not.toBeNull();
    expect((await anchorPort().findLiveThread(refToHex(stageId)))?.datum.state).toBe("InProgress");
  });

  it("si juzgar lo firma otra clave, certificar antes del plazo es 409 para el certifier", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const res = await alta(
      configuradas(Array(10).fill(1000), { review: otra, deadline: "2099-01-01T00:00:00.000Z" })
    );
    const stageId = res.body.stages[0].id as string;
    expect((await mover(stageId, "InProgress")).status).toBe(200);

    const certificador = await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.certificador.email)
      .executeTakeFirstOrThrow();
    await sembrarMembresias(db, res.body.id, [
      { userId: certificador.id, membershipRole: "verifier" }
    ]);
    // Sin evidencia, una etapa crítica frena antes en STAGE_EVIDENCE_REQUIRED: acá importa la firma.
    await db
      .updateTable("Stage")
      .set({ validationCritical: false })
      .where("id", "=", stageId)
      .execute();
    const tokenCertificador = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: FIXTURES.certificador.email, password: FIXTURES.certificador.password })
    ).body.token;

    const certificar = await request(app)
      .post(`/api/v1/certifier/stages/${stageId}/certify`)
      .set("Authorization", `Bearer ${tokenCertificador}`);

    expect(certificar.status).toBe(409);
    expect(certificar.body.code).toBe("STAGE_POLICY_DEADLINE_NOT_REACHED");
    expect(await transiciones(stageId)).toHaveLength(1);
  });

  it("sin operador (anclaje inhabilitado) no hay hilo que proteger: la transición sigue", async () => {
    vi.stubEnv("HILOS_V2", "true");
    const res = await alta(
      configuradas(Array(10).fill(1000), { start: otra, deadline: "2099-01-01T00:00:00.000Z" })
    );
    const stageId = res.body.stages[0].id as string;
    const puerto = anchorPort() as { operatorKeyHash: string | null };
    const antes = puerto.operatorKeyHash;
    puerto.operatorKeyHash = null;
    try {
      const avance = await mover(stageId, "InProgress");
      expect(avance.status).toBe(200);
      expect(avance.body.anchor.status).toBe("Failed");
    } finally {
      puerto.operatorKeyHash = antes;
    }
  });
});
