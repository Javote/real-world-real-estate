import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { usuarioConSesion } from "./helpers/sesion.js";

type Cuenta = { id: string; token: string };
let comprador: Cuenta;
let certifier: Cuenta;
let unidad: string;
let etapa: string;
let evidencia: string;

async function entrar(f: { email: string; password: string }): Promise<Cuenta> {
  const res = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: f.email, password: f.password });
  return { id: res.body.user.id, token: res.body.token };
}

const abrir = (path: string, token: string, body?: object) =>
  request(app).post(`/api/v1${path}/opens`).set("Authorization", `Bearer ${token}`).send(body);

const aperturasDe = (entityId: string) =>
  db
    .selectFrom("AuditLog")
    .select(["actorUserId", "action", "entityType", "entityId", "metadataJson", "canal"])
    .where("entityId", "=", entityId)
    .where("action", "=", "ITEM_OPENED")
    .orderBy("createdAt")
    .execute();

beforeAll(async () => {
  comprador = await entrar(FIXTURES.investor);
  certifier = await entrar(FIXTURES.certificador);

  const suya = await db
    .selectFrom("Unit")
    .select(["id", "projectId"])
    .where("investorId", "=", comprador.id)
    .executeTakeFirstOrThrow();
  unidad = suya.id;

  const ahora = new Date();
  etapa = createId();
  evidencia = createId();
  await db
    .insertInto("Stage")
    .values({
      id: etapa,
      projectId: suya.projectId,
      name: "Etapa que se abre",
      sequenceOrder: 700_001,
      state: "InProgress",
      validationCritical: false,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  await db
    .insertInto("Evidence")
    .values({
      id: evidencia,
      projectId: suya.projectId,
      stageId: etapa,
      uploadedById: comprador.id,
      evidenceType: "document",
      category: "permit",
      authoritative: false,
      originalFilename: "permiso-de-obra.pdf",
      storedFilename: `${evidencia}.pdf`,
      storagePath: `/tmp/no-existe/${evidencia}.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 1,
      sha256Hash: "e".repeat(64),
      uploadedAt: ahora,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
});

describe("POST …/opens: lo que una persona abrió a propósito", () => {
  it("el comprador abre su unidad: una fila con quién, qué y qué vista, sin ningún nombre", async () => {
    const res = await abrir(`/investor/units/${unidad}`, comprador.token);

    expect(res.status).toBe(204);
    expect(await aperturasDe(unidad)).toEqual([
      {
        actorUserId: comprador.id,
        action: "ITEM_OPENED",
        entityType: "Unit",
        entityId: unidad,
        metadataJson: '{"view":"timeline"}',
        canal: "web"
      }
    ]);
  });

  it("el certifier abre la etapa, su documento y su prueba, y descarga: cuatro filas distintas", async () => {
    expect((await abrir(`/stages/${etapa}`, certifier.token)).status).toBe(204);
    for (const view of ["document", "proof", "download"]) {
      const res = await abrir(`/evidence/${evidencia}`, certifier.token, { view });
      expect(res.status).toBe(204);
    }

    expect(await aperturasDe(etapa)).toMatchObject([
      { actorUserId: certifier.id, entityType: "Stage", metadataJson: '{"view":"stage"}' }
    ]);
    expect((await aperturasDe(evidencia)).map((a) => a.metadataJson)).toEqual([
      '{"view":"document"}',
      '{"view":"proof"}',
      '{"view":"download"}'
    ]);
  });

  it("quien no puede leerlo no puede registrarlo, y no queda ninguna fila", async () => {
    const otroComprador = await usuarioConSesion("buyer", "sin-unidad");
    const otroCertifier = await usuarioConSesion("verifier", "sin-proyecto");
    const antes = [
      await aperturasDe(unidad),
      await aperturasDe(etapa),
      await aperturasDe(evidencia)
    ];

    expect((await abrir(`/investor/units/${unidad}`, otroComprador.token)).status).toBe(403);
    expect((await abrir(`/stages/${etapa}`, otroCertifier.token)).status).toBe(403);
    expect(
      (await abrir(`/evidence/${evidencia}`, otroCertifier.token, { view: "document" })).status
    ).toBe(403);
    expect((await abrir(`/stages/${createId()}`, certifier.token)).status).toBe(404);
    expect((await request(app).post(`/api/v1/stages/${etapa}/opens`)).status).toBe(401);

    expect([
      await aperturasDe(unidad),
      await aperturasDe(etapa),
      await aperturasDe(evidencia)
    ]).toEqual(antes);
  });

  it("la vista es una de las tres, y el cuerpo no trae nada más", async () => {
    for (const body of [{}, { view: "list" }, { view: "document", nombre: "x" }]) {
      expect((await abrir(`/evidence/${evidencia}`, certifier.token, body)).status).toBe(400);
    }
  });
});
