import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { sembrarUnidadVendida } from "../src/db/fixtures.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

// Lo que pasa entre leer el dossier y dejar la constancia: otro notary decidió en el medio.
const ganchos = vi.hoisted(() => ({ enElMedio: null as null | (() => Promise<void>) }));

vi.mock("../src/modules/dossier/queries.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/modules/dossier/queries.js")>();
  return {
    ...real,
    insumosDe: async (...args: Parameters<typeof real.insumosDe>) => {
      const insumos = await real.insumosDe(...args);
      const enElMedio = ganchos.enElMedio;
      ganchos.enElMedio = null;
      await enElMedio?.();
      return insumos;
    }
  };
});

const tokens = {} as Record<keyof typeof FIXTURES, string>;
let projectId: string;
let investorId: string;
let developerId: string;

const idDe = async (email: string) =>
  (await db.selectFrom("User").select("id").where("email", "=", email).executeTakeFirstOrThrow())
    .id;

const pedir = (tk: string, path: string) =>
  request(app).get(`/api/v1${path}`).set("Authorization", `Bearer ${tk}`);

async function venta() {
  const { unitId, contractId } = await sembrarUnidadVendida(db, {
    projectId,
    investorId,
    unitReference: `SECCIONES-${createId()}`,
    floor: 1,
    sizeM2: 40,
    priceMinorUnits: 5_000_000,
    currency: "USD"
  });
  const { id: dossierId } = await db
    .selectFrom("Dossier")
    .select("id")
    .where("unitId", "=", unitId)
    .executeTakeFirstOrThrow();
  const { body } = await pedir(tokens.notario, `/notary/dossiers/${dossierId}`);
  return { unitId, contractId, dossierId, masterHash: body.masterHash as string };
}

async function conPdf(contractId: string, sha256Hash: string) {
  const ahora = new Date();
  await db
    .updateTable("ContractDocument")
    .set({ replacedAt: ahora })
    .where("contractId", "=", contractId)
    .where("replacedAt", "is", null)
    .execute();
  await db
    .insertInto("ContractDocument")
    .values({
      id: createId(),
      contractId,
      uploadedById: developerId,
      storagePath: `contracts/${createId()}`,
      sha256Hash,
      sizeBytes: 10,
      uploadedAt: ahora
    })
    .execute();
}

const secciones = (dossierId: string, tk = tokens.notario) =>
  pedir(tk, `/notary/dossiers/${dossierId}/sections`);

const revisar = (
  dossierId: string,
  cuerpo: { section: string; masterHash: string; contractSha256: string | null },
  tk = tokens.notario
) =>
  request(app)
    .post(`/api/v1/notary/dossiers/${dossierId}/sections`)
    .set("Authorization", `Bearer ${tk}`)
    .send(cuerpo);

const auditados = (dossierId: string) =>
  db
    .selectFrom("AuditLog")
    .select(["action", "metadataJson"])
    .where("entityId", "=", dossierId)
    .execute();

beforeAll(async () => {
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  investorId = await idDe(FIXTURES.investor.email);
  developerId = await idDe(FIXTURES.activo.email);
  for (const quien of ["admin", "notario", "investor", "activo"] as const) {
    const { email, password } = FIXTURES[quien];
    const { body } = await request(app).post("/api/v1/auth/login").send({ email, password });
    tokens[quien] = body.token;
  }
});

afterAll(async () => {
  await db.destroy();
});

describe("GET /notary/dossiers/:id/sections", () => {
  it("sin revisar: las tres secciones y el contrato, todavía sin PDF", async () => {
    const { dossierId, contractId } = await venta();
    const res = await secciones(dossierId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      contract: { id: contractId, totalMinorUnits: 5_000_000, currency: "USD", document: null },
      sections: ["identity", "legal", "financial"].map((section) => ({
        section,
        reviewedAt: null,
        reviewedBy: null,
        outdated: false
      }))
    });
  });

  it("el PDF del contrato llega con su hash, y sin TXID mientras no se ancla", async () => {
    const { dossierId, contractId } = await venta();
    await conPdf(contractId, "a".repeat(64));
    const { body } = await secciones(dossierId);
    expect(body.contract.document).toMatchObject({
      sha256Hash: "a".repeat(64),
      confirmedAt: null,
      txid: null
    });
  });

  it("un dossier que no existe es 404, y uno sin contrato lo dice", async () => {
    expect((await secciones(createId())).status).toBe(404);
    const { dossierId, contractId } = await venta();
    await db.deleteFrom("Contract").where("id", "=", contractId).execute();
    expect((await secciones(dossierId)).body.contract).toBeNull();
    const { masterHash } = (await pedir(tokens.notario, `/notary/dossiers/${dossierId}`)).body;
    const res = await revisar(dossierId, { section: "legal", masterHash, contractSha256: null });
    expect(res.status).toBe(200);
  });

  it("lo leen el notario y el admin; el comprador y el developer, no", async () => {
    const { dossierId } = await venta();
    expect((await secciones(dossierId, tokens.admin)).status).toBe(200);
    expect((await secciones(dossierId, tokens.investor)).status).toBe(403);
    expect((await secciones(dossierId, tokens.activo)).status).toBe(403);
  });
});

describe("POST /notary/dossiers/:id/sections", () => {
  it("deja la constancia con quién y cuándo, y repetirla no escribe nada", async () => {
    const { dossierId, masterHash } = await venta();
    const visto = { section: "legal", masterHash, contractSha256: null };
    const res = await revisar(dossierId, visto);
    expect(res.status).toBe(200);
    expect(res.body.sections[1]).toEqual({
      section: "legal",
      reviewedAt: expect.any(String),
      reviewedBy: expect.any(String),
      outdated: false
    });
    expect(res.body.sections[0].reviewedAt).toBeNull();

    expect((await revisar(dossierId, visto)).body).toEqual(res.body);
    const audits = await auditados(dossierId);
    expect(audits.map((a) => a.action)).toEqual(["REVIEW_DOSSIER_SECTION"]);
    expect(JSON.parse(audits[0]!.metadataJson!)).toEqual(visto);
  });

  it("dos a la vez dejan una sola constancia y un solo audit", async () => {
    const { dossierId, masterHash } = await venta();
    const visto = { section: "financial", masterHash, contractSha256: null };
    const dos = await Promise.all([revisar(dossierId, visto), revisar(dossierId, visto)]);
    expect(dos.map((r) => r.status)).toEqual([200, 200]);
    expect(await auditados(dossierId)).toHaveLength(1);
  });

  it("si cambia el PDF del contrato, la legal y la financiera quedan viejas; la de identidad, no", async () => {
    const { dossierId, contractId, masterHash } = await venta();
    for (const section of ["identity", "legal", "financial"]) {
      await revisar(dossierId, { section, masterHash, contractSha256: null });
    }
    await conPdf(contractId, "b".repeat(64));
    const { body } = await secciones(dossierId);
    expect(body.sections.map((s: { outdated: boolean }) => s.outdated)).toEqual([
      false,
      true,
      true
    ]);

    const res = await revisar(dossierId, {
      section: "legal",
      masterHash,
      contractSha256: "b".repeat(64)
    });
    expect(res.body.sections[1].outdated).toBe(false);
  });

  it("con un hash que ya no es el vigente es 409 DOSSIER_CHANGED, el del dossier o el del PDF", async () => {
    const { dossierId, contractId, masterHash } = await venta();
    await conPdf(contractId, "c".repeat(64));
    for (const visto of [
      { masterHash: "0".repeat(64), contractSha256: "c".repeat(64) },
      { masterHash, contractSha256: null }
    ]) {
      const res = await revisar(dossierId, { section: "legal", ...visto });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("DOSSIER_CHANGED");
    }
    expect(await auditados(dossierId)).toEqual([]);
  });

  it("en un dossier firmado no se agrega nada, y lo revisado antes se sigue viendo", async () => {
    const { dossierId, masterHash } = await venta();
    await revisar(dossierId, { section: "legal", masterHash, contractSha256: null });
    await db
      .updateTable("Dossier")
      .set({ status: "signed", masterHash, signedAt: new Date() })
      .where("id", "=", dossierId)
      .execute();
    expect((await secciones(dossierId)).body.sections[1].outdated).toBe(false);
    const res = await revisar(dossierId, {
      section: "financial",
      masterHash,
      contractSha256: null
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("DOSSIER_NOT_REVIEWABLE");
  });

  it("si otro lo rechaza en el medio, 409 y ni constancia ni audit", async () => {
    const { dossierId, masterHash } = await venta();
    ganchos.enElMedio = async () => {
      await db
        .updateTable("Dossier")
        .set({ status: "rejected", masterHash })
        .where("id", "=", dossierId)
        .execute();
    };
    const res = await revisar(dossierId, { section: "legal", masterHash, contractSha256: null });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("DOSSIER_NOT_REVIEWABLE");
    expect(await auditados(dossierId)).toEqual([]);
  });

  it("solo la deja el notario: ni el admin ni el comprador", async () => {
    const { dossierId, masterHash } = await venta();
    const visto = { section: "legal", masterHash, contractSha256: null };
    expect((await revisar(dossierId, visto, tokens.admin)).status).toBe(403);
    expect((await revisar(dossierId, visto, tokens.investor)).status).toBe(403);
    expect((await revisar(createId(), visto)).status).toBe(404);
    expect((await revisar(dossierId, { ...visto, section: "otra" })).status).toBe(400);
  });
});
