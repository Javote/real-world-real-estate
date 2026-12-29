import { createHash } from "node:crypto";
import { merkleRootFromProof } from "@plataforma/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { firmaPara } from "./helpers/passkey.js";
import { crearStageMinteado } from "./helpers/stages.js";

const sha256Pair = (a: string, b: string) =>
  createHash("sha256")
    .update(Buffer.from(a + b, "hex"))
    .digest("hex");
const pdf = () => Buffer.from(`%PDF-1.4\nevidencia ${createId()}\n%%EOF\n`);

let miembro: string;
let projectId: string;
let actorId: string;
let contador = Math.floor(Math.random() * 1_000_000) + 4_000_000;

const nuevoStage = async () =>
  (
    await crearStageMinteado({
      projectId,
      name: "Stage de cobertura A2 (evidence)",
      sequenceOrder: ++contador,
      actorUserId: actorId
    })
  ).id;

async function subirLote(n: number) {
  const sId = await nuevoStage();
  const req = request(app)
    .post(`/api/v1/developer/projects/${projectId}/stages/${sId}/evidence`)
    .set("Authorization", `Bearer ${miembro}`)
    .field("evidenceType", "document")
    .field("category", "avance");
  const archivos = Array.from({ length: n }, () => pdf());
  for (const [i, a] of archivos.entries())
    req.attach("file", a, { filename: `${i}.pdf`, contentType: "application/pdf" });
  req.field("signature", await firmaPara(miembro, sId, archivos));
  const res = await req;
  expect(res.status).toBe(201);
  return res.body as {
    bundleId: string;
    merkleRoot: string;
    evidences: { id: string; sha256Hash: string }[];
  };
}

const pedirPrueba = (bundleId: string, fileHash: string) =>
  request(app)
    .get(`/api/v1/evidence/${bundleId}/proof/${fileHash}`)
    .set("Authorization", `Bearer ${miembro}`);

beforeAll(async () => {
  miembro = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password })
  ).body.token;
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  actorId = (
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

describe("GET /evidence/:bundleId/proof/:fileHash — bundle de más de un archivo", () => {
  it("devuelve un camino no vacío que, recorrido desde la hoja, da la raíz anclada", async () => {
    const lote = await subirLote(3);

    for (const { sha256Hash } of lote.evidences) {
      const res = await pedirPrueba(lote.bundleId, sha256Hash);

      expect(res.status).toBe(200);
      expect(res.body.leaf).toBe(sha256Hash);
      expect(res.body.merkleRoot).toBe(lote.merkleRoot);
      expect(res.body.proof.length).toBeGreaterThan(0);
      expect(merkleRootFromProof(sha256Hash, res.body.proof, sha256Pair)).toBe(lote.merkleRoot);
    }
  });

  it("un bundle con una hoja corrupta en la base no arma un camino sobre basura: 404", async () => {
    const lote = await subirLote(2);
    const otra = (await subirLote(1)).evidences[0]!;
    await db
      .insertInto("EvidenceBundleItem")
      .values({ bundleId: lote.bundleId, evidenceId: otra.id, sha256Hash: "A".repeat(64) })
      .execute();

    const res = await pedirPrueba(lote.bundleId, lote.evidences[0]!.sha256Hash);

    expect(res.status).toBe(404);
  });

  it("un :fileHash que no es hex64 es 400, con el campo que falla", async () => {
    const lote = await subirLote(1);

    const res = await pedirPrueba(lote.bundleId, "no-es-un-hash");

    expect(res.status).toBe(400);
    expect(res.body.data.issues[0].path).toEqual(["fileHash"]);
  });
});

describe("GET /evidence/:id", () => {
  it("una evidencia sin etapa sale con `stage` en null y sin dónde está guardada", async () => {
    const { id } = (await subirLote(1)).evidences[0]!;
    await db.updateTable("Evidence").set({ stageId: null }).where("id", "=", id).execute();

    const res = await request(app)
      .get(`/api/v1/evidence/${id}`)
      .set("Authorization", `Bearer ${miembro}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id,
      stage: null,
      project: { id: projectId },
      uploadedBy: { id: actorId, email: FIXTURES.activo.email }
    });
    expect(res.body).not.toHaveProperty("storagePath");
  });
});
