import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

let tokenAdmin: string;
let tokenDev: string;
let proyecto: string;

const login = (f: { email: string; password: string }) =>
  request(app).post("/api/v1/auth/login").send({ email: f.email, password: f.password });

async function crearEvento(minutosHastaConfirmar: number | null) {
  const inicio = new Date();
  const fin =
    minutosHastaConfirmar === null
      ? null
      : new Date(inicio.getTime() + minutosHastaConfirmar * 60_000);
  await db
    .insertInto("OnChainEvent")
    .values({
      id: createId(),
      projectId: proyecto,
      stageId: null,
      evidenceId: null,
      referenceId: createId(),
      eventIndex: 0,
      eventType: "INVITATION_ACCEPTED",
      fromState: null,
      toState: null,
      commitment: "a".repeat(64),
      status: fin ? "Confirmed" : "Pending",
      txid: fin ? createId().padEnd(64, "0") : null,
      network: fin ? "Preprod" : null,
      outputRef: null,
      blockTimestamp: fin,
      createdAt: inicio,
      updatedAt: fin ?? inicio
    })
    .execute();
}

async function crearEventoConfirmado(opts: {
  minutosHastaBloque: number;
  minutosHastaLectura: number;
}) {
  const inicio = new Date();
  const bloque = new Date(inicio.getTime() + opts.minutosHastaBloque * 60_000);
  const lectura = new Date(inicio.getTime() + opts.minutosHastaLectura * 60_000);

  await db
    .insertInto("OnChainEvent")
    .values({
      id: createId(),
      projectId: proyecto,
      stageId: null,
      evidenceId: null,
      referenceId: createId(),
      eventIndex: 0,
      eventType: "INVITATION_ACCEPTED",
      fromState: null,
      toState: null,
      commitment: "a".repeat(64),
      status: "Confirmed",
      txid: createId().padEnd(64, "0"),
      network: "Preprod",
      outputRef: null,
      blockTimestamp: bloque,
      createdAt: inicio,
      updatedAt: lectura
    })
    .execute();
}

beforeAll(async () => {
  const proj = await db
    .selectFrom("Project")
    .select("id")
    .where("slug", "=", FIXTURES.proyecto.slug)
    .executeTakeFirstOrThrow();
  proyecto = proj.id;

  tokenAdmin = (await login(FIXTURES.admin)).body.token;
  tokenDev = (await login(FIXTURES.activo)).body.token;
});

afterAll(async () => {
  await db.deleteFrom("OnChainEvent").where("eventType", "=", "INVITATION_ACCEPTED").execute();
});

describe("GET /audit-logs", () => {
  const pedir = (token: string) =>
    request(app).get("/api/v1/audit-logs").set("Authorization", `Bearer ${token}`);

  it("el admin ve las últimas 200 filas, de la más nueva a la más vieja, sin nombre ni rol", async () => {
    const { status, body } = await pedir(tokenAdmin);
    expect(status).toBe(200);
    expect(body.length).toBeGreaterThan(0);
    expect(body.length).toBeLessThanOrEqual(200);
    expect(Object.keys(body[0]).sort()).toEqual([
      "action",
      "actorUserId",
      "createdAt",
      "entityId",
      "entityType",
      "id",
      "metadataJson"
    ]);
    const fechas = body.map((f: { createdAt: string }) => f.createdAt);
    expect(fechas).toEqual([...fechas].sort().reverse());
  });

  it("un developer recibe 403, y sin sesión 401", async () => {
    expect((await pedir(tokenDev)).status).toBe(403);
    expect((await request(app).get("/api/v1/audit-logs")).status).toBe(401);
  });
});

describe("GET /audit-logs/telemetry/reservation-to-escrow", () => {
  it("solo admin — un developer recibe 403", async () => {
    const res = await request(app)
      .get("/api/v1/audit-logs/telemetry/reservation-to-escrow")
      .set("Authorization", `Bearer ${tokenDev}`);
    expect(res.status).toBe(403);
  });

  it("sin muestras confirmadas: sampleSize 0, mediana null", async () => {
    await crearEvento(null);

    const res = await request(app)
      .get("/api/v1/audit-logs/telemetry/reservation-to-escrow")
      .set("Authorization", `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(200);
    expect(res.body.sampleSize).toBe(0);
    expect(res.body.medianMinutes).toBeNull();
  });

  it("calcula la mediana en minutos sobre los eventos confirmados", async () => {
    await db.deleteFrom("OnChainEvent").where("eventType", "=", "INVITATION_ACCEPTED").execute();
    await crearEvento(4);
    await crearEvento(8);
    await crearEvento(20);

    const res = await request(app)
      .get("/api/v1/audit-logs/telemetry/reservation-to-escrow")
      .set("Authorization", `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(200);
    expect(res.body.sampleSize).toBe(3);
    expect(res.body.medianMinutes).toBeCloseTo(8, 1);
    expect(res.body.maxMinutes).toBeCloseTo(20, 1);
    expect(res.body.withBlockTimestampCount).toBe(3);
  });

  describe("SPEC-214 — mide contra blockTimestamp, no contra updatedAt", () => {
    it("con blockTimestamp y updatedAt divergentes, mide la latencia de cadena real", async () => {
      await db.deleteFrom("OnChainEvent").where("eventType", "=", "INVITATION_ACCEPTED").execute();
      await crearEventoConfirmado({ minutosHastaBloque: 3, minutosHastaLectura: 40 });

      const res = await request(app)
        .get("/api/v1/audit-logs/telemetry/reservation-to-escrow")
        .set("Authorization", `Bearer ${tokenAdmin}`);

      expect(res.status).toBe(200);
      expect(res.body.sampleSize).toBe(1);
      expect(res.body.medianMinutes).toBeCloseTo(3, 1);
      expect(res.body.withBlockTimestampCount).toBe(1);
    });

    it("un blockTimestamp anterior a createdAt se descarta, no se publica un negativo", async () => {
      await db.deleteFrom("OnChainEvent").where("eventType", "=", "INVITATION_ACCEPTED").execute();
      await crearEventoConfirmado({ minutosHastaBloque: -5, minutosHastaLectura: 10 });
      await crearEventoConfirmado({ minutosHastaBloque: 6, minutosHastaLectura: 6 });

      const res = await request(app)
        .get("/api/v1/audit-logs/telemetry/reservation-to-escrow")
        .set("Authorization", `Bearer ${tokenAdmin}`);

      expect(res.status).toBe(200);
      expect(res.body.sampleSize).toBe(1);
      expect(res.body.medianMinutes).toBeCloseTo(6, 1);
      expect(res.body.medianMinutes).toBeGreaterThanOrEqual(0);
    });
  });
});
