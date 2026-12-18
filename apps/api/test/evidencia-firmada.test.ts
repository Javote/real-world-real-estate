import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mensajeDelLote } from "@plataforma/shared";
import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { VIDA_DEL_CHALLENGE_MS } from "../src/modules/passkeys/casos.js";
import { challengeDelLote } from "../src/platform/webauthn.js";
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

const pdf = () => Buffer.from(`%PDF-1.4\nfirmada ${createId()}\n%%EOF\n`);

let dev: string;
let devId: string;
let ajeno: string;
let projectId: string;
let autenticador: Autenticador;

beforeAll(async () => {
  dev = await login(FIXTURES.activo);
  ajeno = await login(FIXTURES.ajeno);
  devId = await idDe(FIXTURES.activo.email);
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  autenticador = await conPasskey(dev);
});

afterAll(async () => {
  await db.destroy();
});

const nuevoStage = async () =>
  (
    await crearStageMinteado({
      projectId,
      name: "Stage de evidencia firmada",
      sequenceOrder: 7_000_000 + Math.floor(Math.random() * 1_000_000),
      actorUserId: devId
    })
  ).id;

const subir = (stageId: string, archivos: Buffer[], firma?: string, token = dev) => {
  const req = request(app)
    .post(`/api/v1/developer/projects/${projectId}/stages/${stageId}/evidence`)
    .set("Authorization", `Bearer ${token}`)
    .field("evidenceType", "document")
    .field("category", "avance");
  for (const [i, a] of archivos.entries()) {
    req.attach("file", a, { filename: `doc-${i}.pdf`, contentType: "application/pdf" });
  }
  if (firma !== undefined) req.field("signature", firma);
  return req;
};

const evidenciasDe = (stageId: string) =>
  db.selectFrom("Evidence").select(["id", "signatureId"]).where("stageId", "=", stageId).execute();

describe("las passkeys de cada uno (D-112)", () => {
  it("se registra, se lista sin su clave pública y se revoca; la fila queda", async () => {
    const token = await login(FIXTURES.activo);
    const propio = crearAutenticador();
    const opciones = await request(app)
      .post("/api/v1/passkeys/registration-options")
      .set("Authorization", `Bearer ${token}`);
    expect(opciones.status).toBe(200);
    expect(opciones.body).toMatchObject({
      rp: { id: "localhost", name: "PropNexus" },
      authenticatorSelection: { userVerification: "required" }
    });
    expect(opciones.body.excludeCredentials.map((c: { id: string }) => c.id)).toContain(
      autenticador.credentialId
    );

    const alta = await request(app)
      .post("/api/v1/passkeys")
      .set("Authorization", `Bearer ${token}`)
      .send(propio.registrar(opciones.body, { sinTransportes: true }));
    expect(alta.status).toBe(201);
    expect(alta.body).toMatchObject({
      credentialId: propio.credentialId,
      transports: [],
      lastUsedAt: null
    });
    expect(alta.body).not.toHaveProperty("publicKey");

    const lista = await request(app)
      .get("/api/v1/passkeys")
      .set("Authorization", `Bearer ${token}`);
    const suya = lista.body.find((p: { id: string }) => p.id === alta.body.id);
    expect(suya).toMatchObject({ transports: [], lastUsedAt: null });
    expect(
      lista.body.find((p: { credentialId: string }) => p.credentialId === autenticador.credentialId)
        .transports
    ).toEqual(["internal"]);

    const baja = await request(app)
      .delete(`/api/v1/passkeys/${alta.body.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(baja.status).toBe(204);
    const otraVez = await request(app)
      .delete(`/api/v1/passkeys/${alta.body.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(otraVez.status).toBe(404);
    const despues = await request(app)
      .get("/api/v1/passkeys")
      .set("Authorization", `Bearer ${token}`);
    expect(despues.body.map((p: { id: string }) => p.id)).not.toContain(alta.body.id);
    expect(
      await db
        .selectFrom("Passkey")
        .select(["publicKey", "revokedAt"])
        .where("id", "=", alta.body.id)
        .executeTakeFirstOrThrow()
    ).toMatchObject({ publicKey: expect.any(String), revokedAt: expect.any(Number) });

    const audits = await db
      .selectFrom("AuditLog")
      .select(["action", "entityType", "metadataJson"])
      .where("entityId", "=", devId)
      .where("action", "in", ["REGISTER_PASSKEY", "REVOKE_PASSKEY"])
      .execute();
    expect(
      audits
        .filter((a) => a.metadataJson?.includes(alta.body.id))
        .map((a) => a.action)
        .sort()
    ).toEqual(["REGISTER_PASSKEY", "REVOKE_PASSKEY"]);
  });

  it("dos dispositivos registrando a la vez: los dos entran, cada uno con su challenge", async () => {
    const token = await login(FIXTURES.ajeno);
    const opciones = () =>
      request(app)
        .post("/api/v1/passkeys/registration-options")
        .set("Authorization", `Bearer ${token}`);
    const [uno, dos] = [await opciones(), await opciones()];
    expect(uno.body.challenge).not.toBe(dos.body.challenge);

    for (const { body } of [uno, dos]) {
      const res = await request(app)
        .post("/api/v1/passkeys")
        .set("Authorization", `Bearer ${token}`)
        .send(crearAutenticador().registrar(body));
      expect(res.status).toBe(201);
    }
  });

  it("pedir opciones de nuevo barre los challenges vencidos de quien pide", async () => {
    const token = await login(FIXTURES.ajeno);
    const ajenoId = await idDe(FIXTURES.ajeno.email);
    await db
      .insertInto("PasskeyChallenge")
      .values({ challenge: `vencido-${ajenoId}`, userId: ajenoId, expiresAt: 1 })
      .execute();

    await request(app)
      .post("/api/v1/passkeys/registration-options")
      .set("Authorization", `Bearer ${token}`);

    expect(
      await db
        .selectFrom("PasskeyChallenge")
        .select("challenge")
        .where("challenge", "=", `vencido-${ajenoId}`)
        .execute()
    ).toEqual([]);
  });

  it("revocar la de otro es 404", async () => {
    const otro = await request(app)
      .delete(
        `/api/v1/passkeys/${(await db.selectFrom("Passkey").select("id").where("credentialId", "=", autenticador.credentialId).executeTakeFirstOrThrow()).id}`
      )
      .set("Authorization", `Bearer ${ajeno}`);
    expect(otro.status).toBe(404);
    expect(otro.body.code).toBe("NOT_FOUND");
  });

  it.each([
    ["sin pedir opciones antes", "sin"],
    ["con otro challenge", "otro"],
    ["con el challenge vencido", "vencido"],
    ["con una atestación que no verifica", "falsa"],
    ["con el challenge ya usado", "usado"],
    ["con un challenge de otro usuario", "deOtro"],
    ["con un clientDataJSON que no es JSON", "basura"],
    ["sin attestationObject", "sinAtestacion"]
  ])("registrar %s es 400 PASSKEY_REGISTRATION_FAILED", async (_, caso) => {
    const token = await login(FIXTURES.ajeno);
    const ajenoId = await idDe(FIXTURES.ajeno.email);
    await db.deleteFrom("PasskeyChallenge").where("userId", "=", ajenoId).execute();
    const nuevo = crearAutenticador();
    let challenge = "c2luLWNoYWxsZW5nZQ";
    if (caso !== "sin") {
      const opciones = await request(app)
        .post("/api/v1/passkeys/registration-options")
        .set("Authorization", `Bearer ${token}`);
      challenge = caso === "otro" ? "b3RybyBjaGFsbGVuZ2U" : opciones.body.challenge;
    }
    if (caso === "vencido") {
      await db
        .updateTable("PasskeyChallenge")
        .set({ expiresAt: Date.now() - VIDA_DEL_CHALLENGE_MS })
        .where("userId", "=", ajenoId)
        .execute();
    }
    if (caso === "usado") {
      const primera = await request(app)
        .post("/api/v1/passkeys")
        .set("Authorization", `Bearer ${token}`)
        .send(crearAutenticador().registrar({ challenge }));
      expect(primera.status).toBe(201);
    }
    if (caso === "deOtro") {
      const opciones = await request(app)
        .post("/api/v1/passkeys/registration-options")
        .set("Authorization", `Bearer ${await login(FIXTURES.activo)}`);
      expect(opciones.status).toBe(200);
      challenge = opciones.body.challenge;
    }
    const respuesta = nuevo.registrar({ challenge }, { atestacionFalsa: caso === "falsa" }) as {
      response: Record<string, unknown>;
    };
    if (caso === "basura") respuesta.response.clientDataJSON = "bm8tanNvbg";
    if (caso === "sinAtestacion") delete respuesta.response.attestationObject;
    const res = await request(app)
      .post("/api/v1/passkeys")
      .set("Authorization", `Bearer ${token}`)
      .send(respuesta);
    expect({ status: res.status, code: res.body.code }).toEqual({
      status: 400,
      code: "PASSKEY_REGISTRATION_FAILED"
    });
  });
});

describe("POST …/evidence · la firma del lote (D-112)", () => {
  it("firmado: entra, guarda la aserción entera y cualquiera la re-verifica sin la API", async () => {
    const stageId = await nuevoStage();
    const archivos = [pdf(), pdf()];
    const res = await subir(stageId, archivos, firmaDelLote(autenticador, stageId, archivos));
    expect(res.status).toBe(201);

    const filas = await evidenciasDe(stageId);
    expect(filas).toHaveLength(2);
    expect(new Set(filas.map((f) => f.signatureId)).size).toBe(1);

    const firma = await db
      .selectFrom("EvidenceSignature")
      .innerJoin("Passkey", "Passkey.id", "EvidenceSignature.passkeyId")
      .select([
        "EvidenceSignature.challenge",
        "EvidenceSignature.authenticatorData",
        "EvidenceSignature.clientDataJSON",
        "EvidenceSignature.signature",
        "EvidenceSignature.userId",
        "Passkey.credentialId",
        "Passkey.publicKey",
        "Passkey.lastUsedAt"
      ])
      .where("EvidenceSignature.id", "=", filas[0]!.signatureId!)
      .executeTakeFirstOrThrow();
    expect(firma.userId).toBe(devId);
    expect(firma.lastUsedAt).toEqual(expect.any(Number));

    // Lo que haría un tercero: rearmar el challenge con la etapa y los hashes, y verificar.
    const hashes = archivos.map((a) => createHash("sha256").update(a).digest("hex"));
    const challenge = isoBase64URL.fromBuffer(
      new Uint8Array(createHash("sha256").update(mensajeDelLote(stageId, hashes)).digest())
    );
    expect(firma.challenge).toBe(challenge);
    const { verified } = await verifyAuthenticationResponse({
      response: {
        id: firma.credentialId,
        rawId: firma.credentialId,
        type: "public-key",
        clientExtensionResults: {},
        response: {
          authenticatorData: firma.authenticatorData,
          clientDataJSON: firma.clientDataJSON,
          signature: firma.signature
        }
      },
      expectedChallenge: challenge,
      expectedOrigin: "http://localhost:3000",
      expectedRPID: "localhost",
      credential: {
        id: firma.credentialId,
        publicKey: isoBase64URL.toBuffer(firma.publicKey),
        counter: 0
      },
      requireUserVerification: true
    });
    expect(verified).toBe(true);
  });

  it("la API y la web arman el mismo challenge", () => {
    const archivos = [pdf(), pdf()];
    expect(challengeDe("s1", archivos)).toBe(
      challengeDelLote(
        "s1",
        archivos.map((a) => createHash("sha256").update(a).digest("hex"))
      )
    );
  });

  const rechazos: [string, (stageId: string, archivos: Buffer[]) => Promise<string | undefined>][] =
    [
      ["sin firma", async () => undefined],
      ["con JSON roto", async () => "{"],
      ["con un JSON que no es una aserción", async () => "null"],
      ["sin id", async () => "{}"],
      [
        "con una passkey que no está registrada",
        async (s, a) => firmaDelLote(crearAutenticador(), s, a)
      ],
      [
        "con la passkey de otra persona",
        async (s, a) => firmaDelLote(await conPasskey(ajeno), s, a)
      ],
      ["sobre otra etapa", async (_, a) => firmaDelLote(autenticador, await nuevoStage(), a)],
      ["sobre otros archivos", async (s) => firmaDelLote(autenticador, s, [pdf()])],
      [
        "con los archivos en otro orden",
        async (s, a) => firmaDelLote(autenticador, s, [...a].reverse())
      ],
      [
        "sin verificar a la persona (UV)",
        async (s, a) => JSON.stringify(autenticador.firmar(challengeDe(s, a), { flags: 0x01 }))
      ],
      [
        "desde otro origen",
        async (s, a) =>
          JSON.stringify(autenticador.firmar(challengeDe(s, a), { origen: "https://otro.example" }))
      ],
      [
        "con la firma adulterada",
        async (s, a) => {
          const aserción = autenticador.firmar(challengeDe(s, a)) as {
            response: { signature: string };
          };
          const otra = JSON.parse(firmaDelLote(autenticador, s, [pdf()]));
          aserción.response.signature = otra.response.signature;
          return JSON.stringify(aserción);
        }
      ]
    ];

  it.each(rechazos)(
    "%s: 400 EVIDENCE_UNSIGNED, sin evidencia ni firma guardadas",
    async (_, firmar) => {
      const stageId = await nuevoStage();
      const archivos = [pdf(), pdf()];
      const res = await subir(stageId, archivos, await firmar(stageId, archivos));
      expect({ status: res.status, code: res.body.code }).toEqual({
        status: 400,
        code: "EVIDENCE_UNSIGNED"
      });
      expect(await evidenciasDe(stageId)).toEqual([]);
      expect(
        await db
          .selectFrom("EvidenceSignature")
          .select("id")
          .where("stageId", "=", stageId)
          .execute()
      ).toEqual([]);
    }
  );

  it("con una passkey revocada: 400 EVIDENCE_UNSIGNED", async () => {
    const token = await login(FIXTURES.activo);
    const revocable = await conPasskey(token);
    const { id } = await db
      .selectFrom("Passkey")
      .select("id")
      .where("credentialId", "=", revocable.credentialId)
      .executeTakeFirstOrThrow();
    await request(app).delete(`/api/v1/passkeys/${id}`).set("Authorization", `Bearer ${token}`);

    const stageId = await nuevoStage();
    const archivos = [pdf()];
    const res = await subir(stageId, archivos, firmaDelLote(revocable, stageId, archivos), token);
    expect(res.body.code).toBe("EVIDENCE_UNSIGNED");
  });

  it("lo que se rechaza por tipo igual estaba firmado: la firma cubre todo el pedido", async () => {
    const stageId = await nuevoStage();
    const archivos = [pdf(), Buffer.from("MZ no es un pdf")];
    const res = await subir(stageId, archivos, firmaDelLote(autenticador, stageId, archivos));
    expect(res.status).toBe(201);
    expect(res.body.rejected).toEqual([{ index: 1, code: "UNSUPPORTED_FILE_TYPE" }]);
  });
});

describe("la prueba lleva la firma, y un tercero la verifica sin la API (SPEC-902 G0-1)", () => {
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const SCRIPT = join(import.meta.dirname, "..", "..", "..", "scripts", "verify-evidence.mjs");

  const pruebaDe = async (bundleId: string, archivo: Buffer) => {
    const res = await request(app)
      .get(`/api/v1/evidence/${bundleId}/proof/${sha(archivo)}`)
      .set("Authorization", `Bearer ${dev}`);
    expect(res.status).toBe(200);
    return res.body;
  };

  const verificar = (prueba: unknown, archivo: Buffer) => {
    const dir = mkdtempSync(join(tmpdir(), "prueba-"));
    try {
      writeFileSync(join(dir, "proof.json"), JSON.stringify(prueba));
      writeFileSync(join(dir, "archivo"), archivo);
      const { status, stdout } = spawnSync(
        process.execPath,
        [SCRIPT, join(dir, "proof.json"), join(dir, "archivo")],
        { encoding: "utf8" }
      );
      return { status, fallas: stdout.split("\n").filter((l) => l.startsWith("FAIL")).length };
    } finally {
      rmSync(dir, { recursive: true });
    }
  };

  const subirLote = async (archivos: Buffer[]) => {
    const stageId = await nuevoStage();
    const res = await subir(stageId, archivos, firmaDelLote(autenticador, stageId, archivos));
    expect(res.status).toBe(201);
    return { stageId, ...res.body } as {
      stageId: string;
      bundleId: string;
      evidences: { id: string }[];
      rejected: unknown[];
    };
  };

  const olvidarLosHashes = async (evidenciaId: string) => {
    const { signatureId } = await db
      .selectFrom("Evidence")
      .select("signatureId")
      .where("id", "=", evidenciaId)
      .executeTakeFirstOrThrow();
    await db
      .updateTable("EvidenceSignature")
      .set({ sha256Hashes: null })
      .where("id", "=", signatureId!)
      .execute();
  };

  it("con un archivo rechazado en el lote: la firma cubre los tres y el script la da por buena", async () => {
    const archivos = [pdf(), Buffer.from("esto no es un PDF"), pdf()];
    const { stageId, bundleId, rejected } = await subirLote(archivos);
    expect(rejected).toHaveLength(1);

    const prueba = await pruebaDe(bundleId, archivos[2]!);
    expect(prueba.signature).toMatchObject({ stageId, fileHashes: archivos.map(sha) });
    expect(verificar(prueba, archivos[2]!)).toEqual({ status: 0, fallas: 0 });
  });

  it("el script rechaza otro archivo, otra etapa y otra clave", async () => {
    const archivos = [pdf(), pdf()];
    const { bundleId } = await subirLote(archivos);
    const prueba = await pruebaDe(bundleId, archivos[0]!);
    const con = (cambio: object) => ({ ...prueba, signature: { ...prueba.signature, ...cambio } });

    // El hash, el camino Merkle y el lote firmado: los tres dependen del archivo.
    expect(verificar(prueba, pdf())).toEqual({ status: 1, fallas: 3 });
    expect(verificar(con({ stageId: "otra" }), archivos[0]!)).toEqual({ status: 1, fallas: 1 });

    const ajena = await conPasskey(ajeno);
    const { publicKey } = await db
      .selectFrom("Passkey")
      .select("publicKey")
      .where("credentialId", "=", ajena.credentialId)
      .executeTakeFirstOrThrow();
    expect(verificar(con({ publicKey }), archivos[0]!)).toEqual({ status: 1, fallas: 1 });
  });

  it("una firma anterior a la 0023 se rehace con los archivos que quedaron", async () => {
    const archivos = [pdf(), pdf()];
    const { bundleId, evidences } = await subirLote(archivos);
    await olvidarLosHashes(evidences[0]!.id);

    const prueba = await pruebaDe(bundleId, archivos[0]!);
    expect(prueba.signature.fileHashes).toEqual(archivos.map(sha));
    expect(verificar(prueba, archivos[0]!).status).toBe(0);
  });

  it("si lo firmado ya no se puede rehacer, la prueba no muestra una firma", async () => {
    const archivos = [pdf(), Buffer.from("esto no es un PDF")];
    const { bundleId, evidences } = await subirLote(archivos);
    await olvidarLosHashes(evidences[0]!.id);

    const prueba = await pruebaDe(bundleId, archivos[0]!);
    expect(prueba.signature).toBeNull();
    expect(verificar(prueba, archivos[0]!)).toEqual({ status: 0, fallas: 0 });
  });

  it("una evidencia sin firmar da la prueba con `signature` nula", async () => {
    const archivos = [pdf()];
    const { bundleId, evidences } = await subirLote(archivos);
    await db
      .updateTable("Evidence")
      .set({ signatureId: null })
      .where("id", "=", evidences[0]!.id)
      .execute();
    expect((await pruebaDe(bundleId, archivos[0]!)).signature).toBeNull();
  });

  it("firmada, no cambia de etapa: 409 EVIDENCE_SIGNED, y lo demás se sigue editando (G0-2)", async () => {
    const { stageId, evidences } = await subirLote([pdf()]);
    const editar = (body: object) =>
      request(app)
        .patch(`/api/v1/evidence/${evidences[0]!.id}`)
        .set("Authorization", `Bearer ${dev}`)
        .send(body);

    const mover = await editar({ stageId: await nuevoStage() });
    expect({ status: mover.status, code: mover.body.code }).toEqual({
      status: 409,
      code: "EVIDENCE_SIGNED"
    });
    expect(await evidenciasDe(stageId)).toHaveLength(1);
    expect((await editar({ stageId, category: "otra" })).status).toBe(200);
  });
});
