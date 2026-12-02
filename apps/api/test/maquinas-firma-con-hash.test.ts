import { createHash } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { sembrarUnidadVendida } from "../src/db/fixtures.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

// AUDITORIA-2026-12-01 H9: el notary firma y rechaza el `masterHash` que vio. Si lo que compromete el
// dossier cambió desde que lo abrió, 409 `DOSSIER_CHANGED` y no se reclama ni se ancla nada.

let tokenNotario: string;
let proyecto: string;
let investor: string;
let usuario: string;

beforeAll(async () => {
  tokenNotario = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.notario.email, password: FIXTURES.notario.password })
  ).body.token;
  proyecto = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  investor = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.investor.email)
      .executeTakeFirstOrThrow()
  ).id;
  usuario = (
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

async function crearDossier(): Promise<string> {
  const { unitId } = await sembrarUnidadVendida(db, {
    projectId: proyecto,
    investorId: investor,
    unitReference: `HASH-${createId()}`,
    floor: 1,
    sizeM2: 40,
    priceMinorUnits: 5_000_000,
    currency: "USD"
  });
  return (
    await db
      .selectFrom("Dossier")
      .select("id")
      .where("unitId", "=", unitId)
      .executeTakeFirstOrThrow()
  ).id;
}

/** Evidencia nueva del proyecto: cambia lo que el dossier compromete, y con eso su hash. */
async function cambiaLoQueCompromete() {
  const ahora = new Date();
  const id = createId();
  await db
    .insertInto("Evidence")
    .values({
      id,
      projectId: proyecto,
      stageId: null,
      uploadedById: usuario,
      evidenceType: "certificate",
      category: "permits",
      authoritative: false,
      issuingAuthority: null,
      originalFilename: `${id}.pdf`,
      storedFilename: `${id}.pdf`,
      storagePath: `/tmp/no-existe/${id}.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 1,
      sha256Hash: createHash("sha256").update(id).digest("hex"),
      uploadedAt: ahora,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
}

const hashQueVe = async (id: string): Promise<string> =>
  (
    await request(app)
      .get(`/api/v1/notary/dossiers/${id}`)
      .set("Authorization", `Bearer ${tokenNotario}`)
  ).body.masterHash;

const firmar = (id: string, cuerpo: object) =>
  request(app)
    .post(`/api/v1/notary/dossiers/${id}/sign`)
    .set("Authorization", `Bearer ${tokenNotario}`)
    .send(cuerpo);

const rechazar = (id: string, cuerpo: object) =>
  request(app)
    .post(`/api/v1/notary/dossiers/${id}/reject`)
    .set("Authorization", `Bearer ${tokenNotario}`)
    .send(cuerpo);

const eventosDe = (id: string) =>
  db.selectFrom("OnChainEvent").select("id").where("referenceId", "=", id).execute();

const fila = (id: string) =>
  db
    .selectFrom("Dossier")
    .select(["status", "masterHash"])
    .where("id", "=", id)
    .executeTakeFirstOrThrow();

describe("firmar con el hash que vio el notary (H9)", () => {
  it("si el dossier cambió desde que lo abrió, 409 DOSSIER_CHANGED y no se ancla nada", async () => {
    const id = await crearDossier();
    const visto = await hashQueVe(id);
    await cambiaLoQueCompromete();

    const res = await firmar(id, { masterHash: visto });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("DOSSIER_CHANGED");
    expect(await eventosDe(id)).toEqual([]);
    expect((await fila(id)).status).toBe("compiled");

    const vigente = await hashQueVe(id);
    expect(vigente).not.toBe(visto);
    const otra = await firmar(id, { masterHash: vigente });
    expect(otra.status).toBe(201);
    expect(otra.body.masterHash).toBe(vigente);
  });

  it("repetir la firma de lo que vio devuelve la que existe; con otro hash, DOSSIER_CHANGED", async () => {
    const id = await crearDossier();
    const visto = await hashQueVe(id);
    expect((await firmar(id, { masterHash: visto })).status).toBe(201);

    expect((await firmar(id, { masterHash: visto })).status).toBe(200);
    const otro = await firmar(id, { masterHash: "0".repeat(64) });
    expect(otro.status).toBe(409);
    expect(otro.body.code).toBe("DOSSIER_CHANGED");
    expect(await eventosDe(id)).toHaveLength(1);
  });

  it("sin hash, o con uno mal formado, 400", async () => {
    const id = await crearDossier();

    expect((await firmar(id, {})).status).toBe(400);
    expect((await firmar(id, { masterHash: "ABC" })).status).toBe(400);
    expect((await fila(id)).status).toBe("compiled");
  });
});

describe("rechazar con el hash que vio el notary (H9)", () => {
  it("si el dossier cambió, 409 DOSSIER_CHANGED: la fila no se toca y no hay audit", async () => {
    const id = await crearDossier();
    const visto = await hashQueVe(id);
    await cambiaLoQueCompromete();

    const res = await rechazar(id, { note: "falta el plano", masterHash: visto });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("DOSSIER_CHANGED");
    expect((await fila(id)).status).toBe("compiled");
    const audits = await db
      .selectFrom("AuditLog")
      .select("id")
      .where("entityId", "=", id)
      .where("action", "=", "REJECT_DOSSIER")
      .execute();
    expect(audits).toEqual([]);
  });

  it("con el hash vigente, rechaza y guarda ese hash como el rechazado", async () => {
    const id = await crearDossier();
    const visto = await hashQueVe(id);

    const res = await rechazar(id, { note: "falta el plano", masterHash: visto });

    expect(res.status).toBe(200);
    expect(await fila(id)).toEqual({ status: "rejected", masterHash: visto });
  });
});
