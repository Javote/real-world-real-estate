import { createHash } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { sembrarUnidadVendida } from "../src/db/fixtures.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import {
  type Autenticador,
  challengeDe,
  conPasskey,
  crearAutenticador,
  firmaDelLote
} from "./helpers/passkey.js";
import { crearStageMinteado } from "./helpers/stages.js";

const login = async (f: { email: string; password: string }) =>
  (await request(app).post("/api/v1/auth/login").send(f)).body.token as string;

const idDe = async (email: string) =>
  (await db.selectFrom("User").select("id").where("email", "=", email).executeTakeFirstOrThrow())
    .id;

const pdf = () => Buffer.from(`%PDF-1.4\ndossier ${createId()}\n%%EOF\n`);

let dev: string;
let devId: string;
let investor: string;
let projectId: string;
let unitId: string;
let autenticador: Autenticador;

let stageId: string;
let evidencia: { id: string; signatureId: string };

beforeAll(async () => {
  dev = await login(FIXTURES.activo);
  devId = await idDe(FIXTURES.activo.email);
  investor = await login(FIXTURES.investor);
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  ({ unitId } = await sembrarUnidadVendida(db, {
    projectId,
    investorId: await idDe(FIXTURES.investor.email),
    unitReference: `FIRMAS-${createId()}`,
    floor: 1,
    sizeM2: 40,
    priceMinorUnits: 5_000_000,
    currency: "USD"
  }));
  autenticador = await conPasskey(dev);
});

beforeEach(async () => {
  stageId = (
    await crearStageMinteado({
      projectId,
      name: "Etapa del dossier",
      sequenceOrder: 6_000_000 + Math.floor(Math.random() * 1_000_000),
      actorUserId: devId
    })
  ).id;
  const archivos = [pdf(), Buffer.from("esto no es un PDF")];
  const pedido = request(app)
    .post(`/api/v1/developer/projects/${projectId}/stages/${stageId}/evidence`)
    .set("Authorization", `Bearer ${dev}`)
    .field("evidenceType", "document")
    .field("category", "avance")
    .field("signature", firmaDelLote(autenticador, stageId, archivos));
  for (const a of archivos) {
    pedido.attach("file", a, { filename: "acta.pdf", contentType: "application/pdf" });
  }
  expect((await pedido).status).toBe(201);
  const fila = await db
    .selectFrom("Evidence")
    .select(["id", "signatureId"])
    .where("stageId", "=", stageId)
    .executeTakeFirstOrThrow();
  evidencia = { id: fila.id, signatureId: fila.signatureId! };
});

afterAll(async () => {
  await db.destroy();
});

const dossier = async () => {
  const res = await request(app)
    .get(`/api/v1/investor/units/${unitId}/dossier`)
    .set("Authorization", `Bearer ${investor}`);
  expect(res.status).toBe(200);
  return res.body as {
    masterHash: string;
    artifacts: { referenceId: string; uploadSignature: unknown }[];
  };
};

const firmaEnElDossier = async () =>
  (await dossier()).artifacts.find((a) => a.referenceId === evidencia.id)!.uploadSignature;

type Asercion = { authenticatorData: string; clientDataJSON: string; signature: string };

const cambiarLaFirma = (cambio: Partial<Asercion> | { sha256Hashes: null }) =>
  db.updateTable("EvidenceSignature").set(cambio).where("id", "=", evidencia.signatureId).execute();

describe("las firmas de la evidencia en el dossier (SPEC-902 G3-4b)", () => {
  it("dice el rol y la fecha de quien subió; en el link público, lo mismo y sin su nombre", async () => {
    const { createdAt } = await db
      .selectFrom("EvidenceSignature")
      .select("createdAt")
      .where("id", "=", evidencia.signatureId)
      .executeTakeFirstOrThrow();
    const firma = { role: "developer", signedAt: new Date(createdAt).toISOString() };
    expect(await firmaEnElDossier()).toEqual(firma);

    const link = await request(app)
      .post(`/api/v1/investor/units/${unitId}/dossier/share`)
      .set("Authorization", `Bearer ${investor}`);
    const publico = await request(app).get(link.body.path);
    expect(publico.status).toBe(200);
    expect(
      publico.body.artifacts.find((a: { referenceId: string }) => a.referenceId === evidencia.id)
        .uploadSignature
    ).toEqual(firma);
    const { fullName, email } = await db
      .selectFrom("User")
      .select(["fullName", "email"])
      .where("id", "=", devId)
      .executeTakeFirstOrThrow();
    expect(publico.text).not.toContain(fullName);
    expect(publico.text).not.toContain(email);
  });

  it("el PDF lleva la misma línea bajo su evidencia, sin el nombre, y ninguna si no verifica (G3-4c)", async () => {
    const renglones = async () => {
      const { sha256Hash } = await db
        .selectFrom("Evidence")
        .select("sha256Hash")
        .where("id", "=", evidencia.id)
        .executeTakeFirstOrThrow();
      const res = await request(app)
        .get(`/api/v1/investor/units/${unitId}/dossier/export.pdf`)
        .set("Authorization", `Bearer ${investor}`)
        .buffer(true)
        .parse((r, listo) => {
          const partes: Buffer[] = [];
          r.on("data", (p: Buffer) => partes.push(p));
          r.on("end", () => listo(null, Buffer.concat(partes).toString("latin1")));
        });
      expect(res.status).toBe(200);
      const texto = (res.body as string)
        .split("\n")
        .flatMap((l) => /^\((.*)\) Tj T\*$/.exec(l)?.[1] ?? []);
      // Con un solo archivo, la raíz de la etapa es ese mismo hash y va antes.
      return { texto, i: texto.lastIndexOf(`  sha256: ${sha256Hash}`) };
    };

    const { signedAt } = (await firmaEnElDossier()) as { signedAt: string };
    const con = await renglones();
    expect(con.texto[con.i + 2]).toBe(`  signed: by developer on ${signedAt}`);
    const { fullName } = await db
      .selectFrom("User")
      .select("fullName")
      .where("id", "=", devId)
      .executeTakeFirstOrThrow();
    expect(con.texto.join("\n")).not.toContain(fullName);

    await cambiarLaFirma({ clientDataJSON: "no es json" });
    const sin = await renglones();
    expect(sin.i).toBeGreaterThan(0);
    expect(sin.texto[sin.i + 2] ?? "").not.toContain("signed:");
  });

  it("una etapa no lleva firma, y la firma no cambia el hash maestro", async () => {
    const antes = await dossier();
    expect(antes.artifacts.find((a) => a.referenceId === stageId)!.uploadSignature).toBeNull();

    await db
      .updateTable("Evidence")
      .set({ signatureId: null })
      .where("id", "=", evidencia.id)
      .execute();
    expect(await firmaEnElDossier()).toBeNull();
    expect((await dossier()).masterHash).toBe(antes.masterHash);
  });

  it("revocar la passkey no saca lo que ya se firmó", async () => {
    const revocar = (revokedAt: number | null) =>
      db
        .updateTable("Passkey")
        .set({ revokedAt })
        .where("credentialId", "=", autenticador.credentialId)
        .execute();
    await revocar(Date.now());
    expect(await firmaEnElDossier()).not.toBeNull();
    await revocar(null);
  });

  it("una firma de antes de la 0023 que no se puede rehacer no se muestra", async () => {
    await cambiarLaFirma({ sha256Hashes: null });
    expect(await firmaEnElDossier()).toBeNull();
  });

  it("si la evidencia está en otra etapa o tiene otro hash, la firma no es de ella", async () => {
    const cambiar = (cambio: { stageId?: string | null; sha256Hash?: string }) =>
      db.updateTable("Evidence").set(cambio).where("id", "=", evidencia.id).execute();
    await cambiar({ stageId: null });
    expect(await firmaEnElDossier()).toBeNull();
    await cambiar({ stageId, sha256Hash: createHash("sha256").update("otro").digest("hex") });
    expect(await firmaEnElDossier()).toBeNull();
  });

  it("una aserción de otra clave, de otro challenge, de otro tipo o ilegible no se muestra", async () => {
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const { challenge } = await db
      .selectFrom("EvidenceSignature")
      .select("challenge")
      .where("id", "=", evidencia.signatureId)
      .executeTakeFirstOrThrow();
    const asercion = (de: Autenticador, sobre: string) => de.firmar(sobre).response as Asercion;

    for (const cambio of [
      asercion(crearAutenticador(), challenge),
      asercion(autenticador, challengeDe(stageId, [pdf()])),
      { clientDataJSON: b64({ type: "webauthn.create", challenge }) },
      { clientDataJSON: "no es json" }
    ]) {
      await cambiarLaFirma(cambio);
      expect(await firmaEnElDossier()).toBeNull();
    }
  });

  it("si quien firmó ya no tiene un rol que sube evidencia, no se dice que firmó con el que tiene", async () => {
    const rol = (role: "developer" | "buyer") =>
      db.updateTable("User").set({ role }).where("id", "=", devId).execute();
    await rol("buyer");
    expect(await firmaEnElDossier()).toBeNull();
    await rol("developer");
  });
});
