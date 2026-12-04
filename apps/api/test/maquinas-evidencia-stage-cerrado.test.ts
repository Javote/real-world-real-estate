import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { compuerta } from "./helpers/compuerta.js";
import { firmaPara } from "./helpers/passkey.js";
import { crearStageMinteado } from "./helpers/stages.js";

// AUDITORIA-2026-12-01 H7: el stage se mira antes de recibir el cuerpo y otra vez en el INSERT. Si
// el certifier lo cerró mientras el archivo subía, la evidencia no entra y no queda nada guardado.

const UPLOAD_DIR = resolve(process.cwd(), process.env.UPLOAD_DIR ?? "./test-uploads");
const archivosEnDisco = () => (existsSync(UPLOAD_DIR) ? readdirSync(UPLOAD_DIR).length : 0);

let token: string;
let projectId: string;
let actorId: string;

beforeAll(async () => {
  token = (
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

describe("la evidencia y el stage cerrado (H7)", () => {
  it("un stage que se cierra durante la subida no recibe la evidencia", async () => {
    const stage = await crearStageMinteado({
      projectId,
      name: "H7",
      sequenceOrder: 993_001,
      validationCritical: false,
      actorUserId: actorId
    });
    await db.updateTable("Stage").set({ state: "InProgress" }).where("id", "=", stage.id).execute();
    const antes = archivosEnDisco();

    // La segunda lectura del stage: la primera es la de antes de recibir el cuerpo.
    const acta = Buffer.from(`%PDF-1.4\nH7 ${createId()}\n%%EOF\n`);
    const firma = await firmaPara(token, stage.id, [acta]);
    const c = compuerta("selectFrom", "Stage", "despues", 1);
    const subida = request(app)
      .post(`/api/v1/developer/projects/${projectId}/stages/${stage.id}/evidence`)
      .set("Authorization", `Bearer ${token}`)
      .field("evidenceType", "document")
      .field("category", "document")
      .field("signature", firma)
      .attach("file", acta, {
        filename: "acta.pdf",
        contentType: "application/pdf"
      })
      .then((r) => r);
    await c.llego;
    await db
      .updateTable("Stage")
      .set({ state: "Completed", certifiedAt: new Date(), certifiedById: actorId })
      .where("id", "=", stage.id)
      .execute();
    c.soltar();
    const res = await subida;

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("STAGE_ALREADY_COMPLETED");
    const evidencias = await db
      .selectFrom("Evidence")
      .select("id")
      .where("stageId", "=", stage.id)
      .execute();
    expect(evidencias).toHaveLength(0);
    const bundles = await db
      .selectFrom("EvidenceBundle")
      .select("id")
      .where("stageId", "=", stage.id)
      .execute();
    expect(bundles).toHaveLength(0);
    expect(archivosEnDisco()).toBe(antes);
  });
});
