import { createHash } from "node:crypto";
import { existsSync, readdirSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { sembrarUnidadVendida } from "../src/db/fixtures.js";
import { createId } from "../src/db/id.js";
import { anchorPort } from "../src/lib/anchor.js";
import { db } from "../src/lib/db.js";
import { storage } from "../src/lib/storage.js";
import { FIXTURES } from "./global-setup.js";

const UPLOAD_DIR = resolve(process.cwd(), process.env.UPLOAD_DIR ?? "./test-uploads");
const archivosEnDisco = () => (existsSync(UPLOAD_DIR) ? readdirSync(UPLOAD_DIR).length : 0);

const pdf = () => Buffer.from(`%PDF-1.4\ncontrato ${createId()}\n%%EOF\n`);
const png = () =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(createId())
  ]);
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

const tokens = {} as Record<keyof typeof FIXTURES, string>;
let projectId: string;
let investorId: string;
let otroCompradorId: string;

const idDe = async (email: string) =>
  (await db.selectFrom("User").select("id").where("email", "=", email).executeTakeFirstOrThrow())
    .id;

async function nuevoContrato(de = investorId) {
  const { contractId } = await sembrarUnidadVendida(db, {
    projectId,
    investorId: de,
    unitReference: `DOC-${createId()}`,
    floor: 1,
    sizeM2: 40,
    priceMinorUnits: 5_000_000,
    currency: "USD"
  });
  return contractId;
}

const subir = (tk: string, contractId: string, buf?: Buffer, tipo = "application/pdf") => {
  const req = request(app)
    .put(`/api/v1/developer/contracts/${contractId}/document`)
    .set("Authorization", `Bearer ${tk}`);
  return buf
    ? req.attach("file", buf, { filename: "Contrato Ana Pérez.pdf", contentType: tipo })
    : req.field("nada", "x");
};

const bajar = (tk: string, contractId: string, prefijo = "") =>
  request(app)
    .get(`/api/v1${prefijo}/contracts/${contractId}/document`)
    .set("Authorization", `Bearer ${tk}`)
    .buffer(true)
    .parse((res, listo) => {
      const pedazos: Buffer[] = [];
      res.on("data", (p: Buffer) => pedazos.push(p));
      res.on("end", () => listo(null, Buffer.concat(pedazos)));
    });

const filas = (contractId: string) =>
  db
    .selectFrom("ContractDocument")
    .selectAll()
    .where("contractId", "=", contractId)
    .orderBy("replacedAt", "desc")
    .execute();

const auditados = (contractId: string) =>
  db
    .selectFrom("AuditLog")
    .select(["id", "action", "metadataJson"])
    .where("entityType", "=", "Contract")
    .where("entityId", "=", contractId)
    .execute();

const confirmar = (contractId: string) =>
  db
    .updateTable("ContractDocument")
    .set({ confirmedAt: new Date() })
    .where("contractId", "=", contractId)
    .where("replacedAt", "is", null)
    .execute();

beforeAll(async () => {
  for (const quien of [
    "activo",
    "ajeno",
    "admin",
    "investor",
    "notario",
    "certificador"
  ] as const) {
    const { email, password } = FIXTURES[quien];
    const res = await request(app).post("/api/v1/auth/login").send({ email, password });
    tokens[quien] = res.body.token;
  }
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  investorId = await idDe(FIXTURES.investor.email);
  otroCompradorId = await idDe(FIXTURES.inactivo.email);
});

afterEach(() => vi.restoreAllMocks());
afterAll(() => db.destroy());

describe("subir el PDF firmado del contrato (SPEC-902 G3-3b)", () => {
  it("guarda el hash del archivo tal cual, lo audita y no guarda ni devuelve su nombre", async () => {
    const id = await nuevoContrato();
    const archivo = pdf();
    const res = await subir(tokens.activo, id, archivo);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      sha256Hash: sha256(archivo),
      uploadedAt: expect.any(String),
      confirmedAt: null,
      txid: null
    });
    const [fila, ...otras] = await filas(id);
    expect(otras).toEqual([]);
    expect(fila).toMatchObject({
      sha256Hash: sha256(archivo),
      sizeBytes: archivo.length,
      uploadedById: await idDe(FIXTURES.activo.email),
      replacedAt: null,
      confirmedAt: null
    });
    expect(JSON.stringify(fila)).not.toContain("Ana");
    const [log, ...mas] = await auditados(id);
    expect(mas).toEqual([]);
    expect(log?.action).toBe("UPLOAD_CONTRACT_DOCUMENT");
    expect(JSON.parse(log?.metadataJson ?? "")).toEqual({ sha256Hash: sha256(archivo) });
  });

  it("otro archivo reemplaza al vigente, y el anterior queda", async () => {
    const id = await nuevoContrato();
    const [primero, segundo] = [pdf(), pdf()];
    await subir(tokens.activo, id, primero);
    const res = await subir(tokens.admin, id, segundo);

    expect(res.status).toBe(200);
    const todas = await filas(id);
    expect(todas.map((f) => [f.sha256Hash, f.replacedAt !== null])).toEqual([
      [sha256(primero), true],
      [sha256(segundo), false]
    ]);
    expect(await Promise.all(todas.map((f) => storage.exists(f.storagePath)))).toEqual([
      true,
      true
    ]);
    expect((await bajar(tokens.activo, id)).body).toEqual(segundo);
  });

  it("el mismo archivo otra vez no escribe nada ni deja un huérfano", async () => {
    const id = await nuevoContrato();
    const archivo = pdf();
    const primera = await subir(tokens.activo, id, archivo);
    const antes = archivosEnDisco();
    const segunda = await subir(tokens.activo, id, archivo);

    expect(segunda.status).toBe(200);
    expect(segunda.body).toEqual(primera.body);
    expect(await filas(id)).toHaveLength(1);
    expect(await auditados(id)).toHaveLength(1);
    expect(archivosEnDisco()).toBe(antes);
  });

  it("confirmado por el comprador ya no se cambia: 409", async () => {
    const id = await nuevoContrato();
    const archivo = pdf();
    await subir(tokens.activo, id, archivo);
    await confirmar(id);
    const antes = archivosEnDisco();
    const res = await subir(tokens.activo, id, pdf());

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CONTRACT_DOCUMENT_CONFIRMED");
    expect((await filas(id)).map((f) => f.sha256Hash)).toEqual([sha256(archivo)]);
    expect(archivosEnDisco()).toBe(antes);
  });

  it("si lo confirma mientras el nuevo sube, gana la confirmación y no queda nada del nuevo", async () => {
    const id = await nuevoContrato();
    const archivo = pdf();
    await subir(tokens.activo, id, archivo);
    const antes = archivosEnDisco();
    const guardar = storage.put.bind(storage);
    vi.spyOn(storage, "put").mockImplementationOnce(async (entrada) => {
      await confirmar(id);
      return guardar(entrada);
    });
    const res = await subir(tokens.activo, id, pdf());

    expect(res.status).toBe(409);
    expect((await filas(id)).map((f) => f.sha256Hash)).toEqual([sha256(archivo)]);
    expect(await auditados(id)).toHaveLength(1);
    expect(archivosEnDisco()).toBe(antes);
  });

  it("dos subidas a la vez dejan un solo vigente", async () => {
    const id = await nuevoContrato();
    const res = await Promise.all([
      subir(tokens.activo, id, pdf()),
      subir(tokens.activo, id, pdf())
    ]);

    expect(res.map((r) => r.status)).toEqual([200, 200]);
    const todas = await filas(id);
    expect(todas).toHaveLength(2);
    expect(todas.filter((f) => f.replacedAt === null)).toHaveLength(1);
  });

  it.each([
    ["una imagen", png(), "image/png"],
    ["una imagen que dice ser un PDF", png(), "application/pdf"],
    ["un PDF que dice ser otra cosa", pdf(), "image/png"]
  ])("%s, 400 y ningún archivo huérfano", async (_caso, buf, tipo) => {
    const id = await nuevoContrato();
    const antes = archivosEnDisco();
    const res = await subir(tokens.activo, id, buf, tipo);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect(await filas(id)).toEqual([]);
    expect(archivosEnDisco()).toBe(antes);
  });

  it("sin archivo, 400", async () => {
    const res = await subir(tokens.activo, await nuevoContrato());
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("File is required");
  });

  it("si lo guardado no es lo que llegó, 500 y no queda registrado", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const id = await nuevoContrato();
    const antes = archivosEnDisco();
    const guardar = storage.put.bind(storage);
    vi.spyOn(storage, "put").mockImplementationOnce(async (entrada) => ({
      ...(await guardar(entrada)),
      sha256: "0".repeat(64)
    }));
    const res = await subir(tokens.activo, id, pdf());
    expect(res.status).toBe(500);
    expect(await filas(id)).toEqual([]);
    expect(archivosEnDisco()).toBe(antes);
  });

  it("solo su developer y el admin lo suben", async () => {
    const id = await nuevoContrato();
    for (const quien of ["ajeno", "investor", "notario", "certificador"] as const) {
      expect((await subir(tokens[quien], id, pdf())).status, quien).toBe(403);
    }
    expect((await subir(tokens.activo, createId(), pdf())).status).toBe(404);
    expect(await filas(id)).toEqual([]);
  });
});

describe("leer el contrato firmado (M2-D1 §4)", () => {
  it("lo bajan su comprador, su developer, el notario y el admin, byte por byte", async () => {
    const id = await nuevoContrato();
    const archivo = pdf();
    await subir(tokens.activo, id, archivo);

    for (const [quien, prefijo] of [
      ["investor", ""],
      ["activo", ""],
      ["admin", ""],
      ["notario", "/notary"]
    ] as const) {
      const res = await bajar(tokens[quien], id, prefijo);
      expect(res.status, quien).toBe(200);
      expect(res.headers["content-type"]).toBe("application/pdf");
      expect(res.headers["content-disposition"]).toBe(`attachment; filename="contract-${id}.pdf"`);
      expect(res.body).toEqual(archivo);
    }
  });

  it("no lo ven otro comprador, otro developer ni el certificador", async () => {
    const id = await nuevoContrato(otroCompradorId);
    await subir(tokens.activo, id, pdf());
    for (const quien of ["investor", "ajeno", "certificador", "notario"] as const) {
      expect((await bajar(tokens[quien], id)).status, quien).toBe(403);
    }
    for (const quien of ["investor", "activo", "certificador"] as const) {
      expect((await bajar(tokens[quien], id, "/notary")).status, quien).toBe(403);
    }
  });

  it("sin documento, o si el archivo no está en el storage, 404", async () => {
    const id = await nuevoContrato();
    expect((await bajar(tokens.activo, id)).status).toBe(404);
    expect((await bajar(tokens.notario, createId(), "/notary")).status).toBe(404);

    await subir(tokens.activo, id, pdf());
    const [fila] = await filas(id);
    unlinkSync(fila!.storagePath);
    expect((await bajar(tokens.activo, id)).status).toBe(404);
  });

  it("el listado del developer trae el vigente, o `null`, y nunca la ruta interna", async () => {
    const [con, sin] = [await nuevoContrato(), await nuevoContrato()];
    await subir(tokens.activo, con, pdf());
    const archivo = pdf();
    const { body } = await subir(tokens.activo, con, archivo);
    const res = await request(app)
      .get(`/api/v1/developer/projects/${projectId}/contracts`)
      .set("Authorization", `Bearer ${tokens.activo}`);

    expect(res.status).toBe(200);
    const de = (id: string) =>
      (res.body as { id: string; document: unknown }[]).filter((c) => c.id === id);
    expect(de(con).map((c) => c.document)).toEqual([body]);
    expect(de(sin).map((c) => c.document)).toEqual([null]);
    expect(JSON.stringify(res.body)).not.toContain("storagePath");
  });

  it("la subida aparece en el historial de su developer y no en el de otro", async () => {
    const id = await nuevoContrato();
    await subir(tokens.activo, id, pdf());
    const [log] = await auditados(id);
    const historial = async (tk: string) =>
      (
        await request(app)
          .get("/api/v1/developer/audit-log?limit=100")
          .set("Authorization", `Bearer ${tk}`)
      ).body.items.map((i: { id: string }) => i.id);

    expect(await historial(tokens.activo)).toContain(log?.id);
    expect(await historial(tokens.ajeno)).not.toContain(log?.id);
  });
});

describe("el comprador confirma que ese es su contrato (SPEC-902 G3-3c)", () => {
  const confirmarComo = (tk: string, contractId: string, sha256Hash: string) =>
    request(app)
      .post(`/api/v1/investor/contracts/${contractId}/document/confirm`)
      .set("Authorization", `Bearer ${tk}`)
      .send({ sha256Hash });
  const conPdf = async () => {
    const id = await nuevoContrato();
    const archivo = pdf();
    await subir(tokens.activo, id, archivo);
    return { id, hash: sha256(archivo) };
  };
  const confirmaciones = async (id: string) =>
    (await auditados(id)).filter((a) => a.action === "CONFIRM_CONTRACT_DOCUMENT");

  it("queda la fecha, se audita con el hash, y desde ahí el archivo no cambia", async () => {
    const { id, hash } = await conPdf();
    const res = await confirmarComo(tokens.investor, id, hash);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sha256Hash: hash, confirmedAt: expect.any(String) });
    const [log, ...mas] = await confirmaciones(id);
    expect(mas).toEqual([]);
    expect(JSON.parse(log?.metadataJson ?? "")).toEqual({ sha256Hash: hash });
    expect((await subir(tokens.activo, id, pdf())).body.code).toBe("CONTRACT_DOCUMENT_CONFIRMED");
  });

  it("repetirla devuelve la primera fecha y no escribe nada", async () => {
    const { id, hash } = await conPdf();
    const primera = await confirmarComo(tokens.investor, id, hash);
    const segunda = await confirmarComo(tokens.investor, id, hash);
    expect(segunda.status).toBe(200);
    expect(segunda.body).toEqual(primera.body);
    expect(await confirmaciones(id)).toHaveLength(1);
  });

  it("si el developer lo reemplazó desde que lo abrió, 409 y no confirma el nuevo", async () => {
    const { id, hash } = await conPdf();
    await subir(tokens.activo, id, pdf());
    const res = await confirmarComo(tokens.investor, id, hash);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CONTRACT_DOCUMENT_CHANGED");
    expect((await filas(id)).map((f) => f.confirmedAt)).toEqual([null, null]);
    expect(await confirmaciones(id)).toEqual([]);
  });

  it("sin documento, 404; con un hash que no es un hash, 400", async () => {
    const id = await nuevoContrato();
    expect((await confirmarComo(tokens.investor, id, "a".repeat(64))).status).toBe(404);
    expect((await confirmarComo(tokens.investor, id, "corto")).status).toBe(400);
  });

  it("solo su comprador: ni otro comprador, ni el developer, ni el admin", async () => {
    const id = await nuevoContrato(otroCompradorId);
    const archivo = pdf();
    await subir(tokens.activo, id, archivo);
    for (const quien of ["investor", "activo", "admin", "notario", "certificador"] as const) {
      expect((await confirmarComo(tokens[quien], id, sha256(archivo))).status, quien).toBe(403);
    }
    expect((await filas(id)).map((f) => f.confirmedAt)).toEqual([null]);
  });

  const eventosDe = (id: string) =>
    db
      .selectFrom("OnChainEvent")
      .selectAll()
      .where("referenceId", "=", id)
      .where("eventType", "=", "CONTRACT_DOCUMENT")
      .execute();

  it("se ancla al confirmarlo: una huella del contrato, el PDF, el monto y la moneda (G3-3d)", async () => {
    const { id, hash } = await conPdf();
    expect(await eventosDe(id)).toEqual([]);
    const anclar = vi.spyOn(anchorPort(), "anchorCommitment");
    const { body } = await confirmarComo(tokens.investor, id, hash);

    const huella = sha256(
      Buffer.from(
        `{"contractId":"${id}","currency":"USD","sha256Hash":"${hash}","totalMinorUnits":5000000}`
      )
    );
    expect(anclar.mock.calls).toEqual([[{ sha256: huella, reference: id }]]);
    const [evento, ...otros] = await eventosDe(id);
    expect(otros).toEqual([]);
    expect(evento).toMatchObject({ projectId, stageId: null, commitment: huella });
    expect(evento?.txid).toEqual(expect.any(String));
    expect(body.txid).toBe(evento?.txid);
  });

  it("si el anclaje falla la confirmación vale, dice pendiente, y repetirla lo ancla sin duplicar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { id, hash } = await conPdf();
    vi.spyOn(anchorPort(), "anchorCommitment").mockRejectedValueOnce(new Error("sin red"));
    const primera = await confirmarComo(tokens.investor, id, hash);
    expect(primera.status).toBe(200);
    expect(primera.body).toMatchObject({ confirmedAt: expect.any(String), txid: null });
    expect((await eventosDe(id)).map((e) => e.status)).toEqual(["Failed"]);

    const segunda = await confirmarComo(tokens.investor, id, hash);
    expect(segunda.body).toEqual({ ...primera.body, txid: expect.any(String) });
    expect(await eventosDe(id)).toHaveLength(1);
  });

  it("dos confirmaciones a la vez anclan una sola vez", async () => {
    const { id, hash } = await conPdf();
    const anclar = vi.spyOn(anchorPort(), "anchorCommitment");
    const res = await Promise.all([
      confirmarComo(tokens.investor, id, hash),
      confirmarComo(tokens.investor, id, hash)
    ]);
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    expect(anclar).toHaveBeenCalledTimes(1);
    expect(await eventosDe(id)).toHaveLength(1);
    expect(await confirmaciones(id)).toHaveLength(1);
  });

  it("en las novedades lo ve su comprador, y no el de otra unidad del proyecto", async () => {
    const { id, hash } = await conPdf();
    const { body } = await confirmarComo(tokens.investor, id, hash);
    const unidadDe = async (contractId: string) =>
      (
        await db
          .selectFrom("Contract")
          .select("unitId")
          .where("id", "=", contractId)
          .executeTakeFirstOrThrow()
      ).unitId;
    const novedades = async (unitId: string) =>
      (
        await request(app)
          .get(`/api/v1/investor/units/${unitId}/news`)
          .set("Authorization", `Bearer ${tokens.admin}`)
      ).body.map((n: { txid: string | null }) => n.txid);

    expect(await novedades(await unidadDe(id))).toContain(body.txid);
    expect(await novedades(await unidadDe(await nuevoContrato()))).not.toContain(body.txid);
  });

  it("los dos lo ven confirmado en su pantalla de contratos", async () => {
    const { id, hash } = await conPdf();
    const { unitId } = await db
      .selectFrom("Contract")
      .select("unitId")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    const leer = async (tk: string, ruta: string) =>
      (await request(app).get(`/api/v1${ruta}`).set("Authorization", `Bearer ${tk}`)).body;
    const delComprador = async () =>
      (await leer(tokens.investor, `/investor/contracts/${unitId}`)).document;

    expect(await delComprador()).toMatchObject({ sha256Hash: hash, confirmedAt: null });
    const { body } = await confirmarComo(tokens.investor, id, hash);
    expect(await delComprador()).toEqual(body);
    const lista = await leer(tokens.activo, `/developer/projects/${projectId}/contracts`);
    expect(lista.find((c: { id: string }) => c.id === id).document).toEqual(body);
  });
});
