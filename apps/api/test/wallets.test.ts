import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { anchorPort } from "../src/lib/anchor.js";
import { db } from "../src/lib/db.js";
import { VIDA_DEL_MENSAJE_MS } from "../src/modules/wallets/casos.js";
import { usuarioConSesion } from "./helpers/sesion.js";
import { walletDePrueba } from "./helpers/wallet.js";

// Lo que pasa entre leer el mensaje y consumirlo: otro pedido llegó primero.
const ganchos = vi.hoisted(() => ({ enElMedio: null as null | (() => Promise<void>) }));

vi.mock("../src/modules/wallets/queries.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/modules/wallets/queries.js")>();
  return {
    ...real,
    vigentePorClave: async (...args: Parameters<typeof real.vigentePorClave>) => {
      const enElMedio = ganchos.enElMedio;
      ganchos.enElMedio = null;
      await enElMedio?.();
      return real.vigentePorClave(...args);
    }
  };
});

type Persona = Awaited<ReturnType<typeof usuarioConSesion>>;

const con = (p: Persona) => `Bearer ${p.token}`;
const propia = (p: Persona) => request(app).get("/api/v1/wallets").set("Authorization", con(p));
const pedir = (p: Persona) =>
  request(app).post("/api/v1/wallets/challenge").set("Authorization", con(p));
const mandar = (p: Persona, cuerpo: object) =>
  request(app).post("/api/v1/wallets").set("Authorization", con(p)).send(cuerpo);
const revocar = (p: Persona, id: string) =>
  request(app).delete(`/api/v1/wallets/${id}`).set("Authorization", con(p));

const mensaje = async (p: Persona) => (await pedir(p)).body.message as string;
const vincular = async (p: Persona, w: ReturnType<typeof walletDePrueba>) =>
  mandar(p, w.firmar(await mensaje(p)));

const auditados = async (p: Persona) =>
  (
    await db
      .selectFrom("AuditLog")
      .select(["action", "metadataJson"])
      .where("entityId", "=", p.id)
      .where("action", "in", ["LINK_WALLET", "REVOKE_WALLET"])
      .execute()
  ).map((a) => ({ action: a.action, ...JSON.parse(a.metadataJson ?? "{}") }));

beforeEach(async () => {
  vi.stubEnv("FIRMAS_DE_PERSONAS", "true");
  vi.stubEnv("CARDANO_NETWORK", "Preprod");
  await db.deleteFrom("Wallet").execute();
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await db.destroy();
});

describe("vincular una wallet (SPEC-902 G2-1a)", () => {
  it("con la firma del mensaje queda vinculada, y nada de lo que sale lleva la clave", async () => {
    const certifier = await usuarioConSesion("verifier");
    expect((await propia(certifier)).body).toEqual({ enabled: true, wallet: null });

    const w = walletDePrueba(1);
    const res = await vincular(certifier, w);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      address: expect.stringMatching(/^addr_test1v/),
      createdAt: expect.any(String)
    });
    expect((await propia(certifier)).body.wallet).toEqual(res.body);

    const fila = await db.selectFrom("Wallet").selectAll().executeTakeFirstOrThrow();
    expect(fila).toMatchObject({ userId: certifier.id, keyHash: w.keyHash, revokedAt: null });
    expect(await auditados(certifier)).toEqual([{ action: "LINK_WALLET", walletId: res.body.id }]);
  });

  it("el mensaje sirve una sola vez, también con dos pedidos a la vez", async () => {
    const dev = await usuarioConSesion("developer");
    const firma = walletDePrueba(1).firmar(await mensaje(dev));
    const dos = await Promise.all([mandar(dev, firma), mandar(dev, firma)]);
    expect(dos.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await auditados(dev)).toHaveLength(1);

    const id = (await propia(dev)).body.wallet.id;
    expect((await revocar(dev, id)).status).toBe(204);
    const repetida = await mandar(dev, firma);
    expect([repetida.status, repetida.body.code]).toEqual([400, "WALLET_LINK_FAILED"]);
  });

  it("si otro pedido consume el mensaje en el medio, este no vincula nada", async () => {
    const dev = await usuarioConSesion("developer");
    const m = await mensaje(dev);
    ganchos.enElMedio = async () => {
      await db.deleteFrom("WalletChallenge").where("message", "=", m).execute();
    };
    const res = await mandar(dev, walletDePrueba(1).firmar(m));
    expect([res.status, res.body.code]).toEqual([400, "WALLET_LINK_FAILED"]);
    expect((await propia(dev)).body.wallet).toBeNull();
    expect(await auditados(dev)).toEqual([]);
  });

  it("no sirve el mensaje de otra persona, uno vencido ni uno que no pidió nadie", async () => {
    const [una, otra] = [await usuarioConSesion("notary"), await usuarioConSesion("notary")];
    const w = walletDePrueba(1);
    const ajeno = await mandar(otra, w.firmar(await mensaje(una)));
    expect(ajeno.body.code).toBe("WALLET_LINK_FAILED");
    expect((await mandar(una, w.firmar("cualquiera"))).body.code).toBe("WALLET_LINK_FAILED");

    const viejo = await mensaje(una);
    await db
      .updateTable("WalletChallenge")
      .set({ expiresAt: Date.now() - 1 })
      .where("message", "=", viejo)
      .execute();
    expect((await mandar(una, w.firmar(viejo))).body.code).toBe("WALLET_LINK_FAILED");

    // Pedir otro limpia los vencidos de esa persona.
    const nuevo = await mensaje(una);
    const vivos = await db
      .selectFrom("WalletChallenge")
      .select(["message", "expiresAt"])
      .where("userId", "=", una.id)
      .execute();
    expect(vivos.map((v) => v.message)).not.toContain(viejo);
    const suyo = vivos.find((v) => v.message === nuevo);
    expect(suyo?.expiresAt).toBeGreaterThan(Date.now() + VIDA_DEL_MENSAJE_MS - 60_000);
  });

  it("una firma que no verifica o una wallet de otra red es 400, y no consume el mensaje", async () => {
    const dev = await usuarioConSesion("developer");
    const m = await mensaje(dev);
    const w = walletDePrueba(1);
    const deOtra = { ...w.firmar(m), signature: walletDePrueba(2).firmar(m).signature };
    expect((await mandar(dev, deOtra)).body.code).toBe("WALLET_LINK_FAILED");
    const deMainnet = walletDePrueba(1, "mainnet").firmar(m);
    expect((await mandar(dev, deMainnet)).body.code).toBe("WALLET_LINK_FAILED");
    expect((await mandar(dev, w.firmar(m))).status).toBe(201);
    expect((await mandar(dev, { ...w.firmar(m), key: "no-es-hex" })).status).toBe(400);
  });

  it("en mainnet el mensaje lo dice, y entra solo una wallet de mainnet", async () => {
    vi.stubEnv("CARDANO_NETWORK", "Mainnet");
    const dev = await usuarioConSesion("developer");
    const m = await mensaje(dev);
    expect(m).toContain(" mainnet ");
    expect((await mandar(dev, walletDePrueba(1).firmar(m))).status).toBe(400);
    const res = await mandar(dev, walletDePrueba(1, "mainnet").firmar(m));
    expect(res.body.address).toMatch(/^addr1/);
  });

  it("una por persona y una persona por wallet; revocada, la puede vincular otra", async () => {
    const [una, otra] = [await usuarioConSesion("verifier"), await usuarioConSesion("notary")];
    const { body } = await vincular(una, walletDePrueba(1));
    const segunda = await vincular(una, walletDePrueba(2));
    expect([segunda.status, segunda.body.code]).toEqual([409, "WALLET_ALREADY_LINKED"]);
    const enUso = await vincular(otra, walletDePrueba(1));
    expect([enUso.status, enUso.body.code]).toEqual([409, "WALLET_IN_USE"]);

    await revocar(una, body.id);
    expect((await vincular(otra, walletDePrueba(1))).status).toBe(201);
  });

  it("la clave del operador no se vincula: solo, cumpliría la firma de otra persona", async () => {
    const puerto = anchorPort() as { operatorKeyHash: string | null };
    const antes = puerto.operatorKeyHash;
    puerto.operatorKeyHash = walletDePrueba(3).keyHash;
    try {
      const res = await vincular(await usuarioConSesion("verifier"), walletDePrueba(3));
      expect([res.status, res.body.code]).toEqual([409, "WALLET_IN_USE"]);
    } finally {
      puerto.operatorKeyHash = antes;
    }
  });
});

describe("revocar una wallet", () => {
  it("la fila queda, y solo la revoca su dueño, una vez", async () => {
    const [una, otra] = [await usuarioConSesion("verifier"), await usuarioConSesion("verifier")];
    const { body } = await vincular(una, walletDePrueba(1));
    expect((await revocar(otra, body.id)).status).toBe(404);
    expect((await revocar(una, createId())).status).toBe(404);
    expect((await revocar(una, body.id)).status).toBe(204);
    expect((await revocar(una, body.id)).status).toBe(404);

    expect((await propia(una)).body.wallet).toBeNull();
    const fila = await db.selectFrom("Wallet").select("revokedAt").executeTakeFirstOrThrow();
    expect(fila.revokedAt).not.toBeNull();
    expect((await auditados(una)).map((a) => a.action)).toEqual(["LINK_WALLET", "REVOKE_WALLET"]);
  });
});

describe("apagado (mainnet hasta G5) y roles", () => {
  it("con FIRMAS_DE_PERSONAS apagada no se vincula nada, y revocar sigue andando", async () => {
    const dev = await usuarioConSesion("developer");
    const m = await mensaje(dev);
    const { body } = await mandar(dev, walletDePrueba(1).firmar(m));

    vi.stubEnv("FIRMAS_DE_PERSONAS", "false");
    expect((await propia(dev)).body.enabled).toBe(false);
    expect((await pedir(dev)).body.code).toBe("WALLETS_DISABLED");
    const res = await mandar(dev, walletDePrueba(1).firmar(m));
    expect([res.status, res.body.code]).toEqual([403, "WALLETS_DISABLED"]);
    expect((await revocar(dev, body.id)).status).toBe(204);
  });

  it("el admin es el operador: no vincula una wallet como persona", async () => {
    expect((await pedir(await usuarioConSesion("admin"))).status).toBe(403);
  });
});
