import { AnchorConfigError } from "@plataforma/cardano";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createAnchorPort } = vi.hoisted(() => ({ createAnchorPort: vi.fn() }));

vi.mock("@plataforma/cardano", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@plataforma/cardano")>()),
  createAnchorPort
}));

const ANCHOR_MODE = process.env.ANCHOR_MODE;
const DATABASE_URL = process.env.DATABASE_URL;
const CARDANO_NETWORK = process.env.CARDANO_NETWORK;

function restaurar(clave: string, valor: string | undefined) {
  if (valor === undefined) delete process.env[clave];
  else process.env[clave] = valor;
}

afterEach(() => {
  restaurar("ANCHOR_MODE", ANCHOR_MODE);
  restaurar("DATABASE_URL", DATABASE_URL);
  restaurar("CARDANO_NETWORK", CARDANO_NETWORK);
  createAnchorPort.mockReset();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("motivoParaNoAnclar", () => {
  it("sin DATABASE_URL, no es remota — el default vacío no matchea libsql:// ni .turso.io", async () => {
    delete process.env.DATABASE_URL;
    process.env.ANCHOR_MODE = "simulated";
    vi.resetModules();
    const { motivoParaNoAnclar } = await import("../src/lib/anchor.js");

    expect(motivoParaNoAnclar()).toBeNull();
  });

  it.each([
    ["real", "file:./.data/test.sqlite"],
    ["simulated", "file:./.data/test.sqlite"]
  ])("Mainnet con ANCHOR_MODE=%s contra una base local inhabilita el puerto", async (modo, url) => {
    process.env.CARDANO_NETWORK = "Mainnet";
    process.env.ANCHOR_MODE = modo;
    process.env.DATABASE_URL = url;
    vi.resetModules();
    const { motivoParaNoAnclar } = await import("../src/lib/anchor.js");

    expect(motivoParaNoAnclar()).toMatch(/Mainnet exige ANCHOR_MODE=real y una base remota/);
  });

  it("Mainnet con ANCHOR_MODE=real contra Turso deja anclar", async () => {
    process.env.CARDANO_NETWORK = "Mainnet";
    process.env.ANCHOR_MODE = "real";
    process.env.DATABASE_URL = "libsql://propnexus-mainnet-javote.aws-us-west-2.turso.io";
    vi.resetModules();
    const { motivoParaNoAnclar } = await import("../src/lib/anchor.js");

    expect(motivoParaNoAnclar()).toBeNull();
  });
});

describe("la conexión con la red", () => {
  const real = { mode: "real" };
  const corte = () =>
    new Error("Transport error", {
      cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })
    });

  async function modulo() {
    vi.resetModules();
    const anchor = await import("../src/lib/anchor.js");
    vi.useFakeTimers();
    return anchor;
  }

  /** Falla los cuatro intentos del arranque. */
  async function arrancarSinRed() {
    const anchor = await modulo();
    for (let i = 0; i < 4; i++) createAnchorPort.mockRejectedValueOnce(corte());
    const arranque = anchor.initAnchorPort();
    await vi.advanceTimersByTimeAsync(7000);
    expect((await arranque).mode).toBe("disabled");
    expect(createAnchorPort).toHaveBeenCalledTimes(4);
    return anchor;
  }

  beforeEach(() => {
    process.env.ANCHOR_MODE = "real";
    process.env.DATABASE_URL = "file:./.data/test.sqlite";
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("prueba de nuevo a 1, 2 y 4 segundos, y quien ancla espera a que conecte", async () => {
    const { anchorPortListo, initAnchorPort } = await modulo();
    createAnchorPort
      .mockRejectedValueOnce(corte())
      .mockRejectedValueOnce(new Error("429 Too Many Requests"))
      .mockRejectedValueOnce(corte())
      .mockResolvedValue(real);

    const arranque = initAnchorPort();
    const listo = anchorPortListo();

    for (const [espera, intentos] of [
      [999, 1],
      [1, 2],
      [1999, 2],
      [1, 3],
      [3999, 3],
      [1, 4]
    ] as const) {
      await vi.advanceTimersByTimeAsync(espera);
      expect(createAnchorPort).toHaveBeenCalledTimes(intentos);
    }
    await expect(arranque).resolves.toBe(real);
    await expect(listo).resolves.toBe(real);
  });

  it("si el arranque no conectó, el próximo que ancla prueba en el momento, y después no se repite", async () => {
    const { anchorPort, anchorPortListo } = await arrancarSinRed();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    createAnchorPort.mockResolvedValue(real);

    await expect(anchorPortListo()).resolves.toBe(real);
    await expect(anchorPortListo()).resolves.toBe(real);

    expect(anchorPort()).toBe(real);
    expect(createAnchorPort).toHaveBeenCalledTimes(5);
    expect(log).toHaveBeenCalledExactlyOnceWith("[anchor] ANCLAJE RECUPERADO");
  });

  it("varios a la vez comparten un solo intento", async () => {
    const { anchorPortListo, anchorPortParaLeer } = await arrancarSinRed();
    createAnchorPort.mockResolvedValue(real);

    const puertos = await Promise.all([anchorPortListo(), anchorPortListo(), anchorPortListo()]);

    expect(puertos).toEqual([real, real, real]);
    await expect(anchorPortParaLeer()).resolves.toBe(real);
    expect(createAnchorPort).toHaveBeenCalledTimes(5);
  });

  it("quien solo lee no espera el reintento, pero lo dispara", async () => {
    const { anchorPortParaLeer } = await arrancarSinRed();
    const { reconciliarAnclajes, reconciliarParaLectura } = await import(
      "../src/domain/reconcile.js"
    );
    let conectar: (puerto: unknown) => void = () => {};
    createAnchorPort.mockReturnValue(
      new Promise((resolver) => {
        conectar = resolver;
      })
    );

    await reconciliarParaLectura({});
    expect((await anchorPortParaLeer()).mode).toBe("disabled");
    expect(createAnchorPort).toHaveBeenCalledTimes(5);

    // El barrido a mano sí lo espera.
    let termino = false;
    const barrido = reconciliarAnclajes().finally(() => {
      termino = true;
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(termino).toBe(false);

    conectar({ mode: "disabled" });
    await expect(barrido).resolves.toEqual({ revisados: 0, confirmados: 0 });
    expect(createAnchorPort).toHaveBeenCalledTimes(5);
  });

  it("quien lee durante el primer intento lo espera, como siempre", async () => {
    const { anchorPortParaLeer, initAnchorPort } = await modulo();
    createAnchorPort.mockResolvedValue(real);

    void initAnchorPort();

    await expect(anchorPortParaLeer()).resolves.toBe(real);
    expect(createAnchorPort).toHaveBeenCalledTimes(1);
  });

  it("una lectura no espera el primer intento más que su plazo", async () => {
    const { initAnchorPort } = await modulo();
    const { reconciliarParaLectura } = await import("../src/domain/reconcile.js");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    createAnchorPort.mockReturnValue(new Promise(() => {}));
    void initAnchorPort();

    let termino = false;
    const lectura = reconciliarParaLectura({}).finally(() => {
      termino = true;
    });
    await vi.advanceTimersByTimeAsync(2999);
    expect(termino).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(lectura).resolves.toBeUndefined();
  });

  it.each([
    ["una clave que falta", "real", new AnchorConfigError("falta la clave"), 1],
    ["el simulador contra una base remota", "simulated", null, 0]
  ])("%s no se reintenta", async (_caso, modo, error, intentos) => {
    process.env.ANCHOR_MODE = modo;
    if (modo === "simulated") process.env.DATABASE_URL = "libsql://x-y.aws-us-west-2.turso.io";
    const { anchorPortListo, anchorPortParaLeer, initAnchorPort } = await modulo();
    createAnchorPort.mockRejectedValue(error);

    expect((await initAnchorPort()).mode).toBe("disabled");
    expect((await anchorPortListo()).mode).toBe("disabled");
    expect((await anchorPortParaLeer()).mode).toBe("disabled");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(createAnchorPort).toHaveBeenCalledTimes(intentos);
  });

  it("el log dice la causa de fondo, y si va a reintentar", async () => {
    await arrancarSinRed();

    expect(console.error).toHaveBeenLastCalledWith(
      expect.stringMatching(
        /hasta que un reintento conecte.*Causa: ECONNRESET.*Motivo: Transport error/s
      )
    );
  });

  it("si la fábrica tira algo que no es un Error, el rechazo lleva ese texto", async () => {
    const { initAnchorPort } = await modulo();
    createAnchorPort.mockRejectedValue("boom-no-es-un-error");
    const arranque = initAnchorPort();
    await vi.advanceTimersByTimeAsync(7000);

    await expect(
      (await arranque).anchorCommitment({ sha256: "e".repeat(64), reference: "ref-opaca" })
    ).rejects.toThrow(/boom-no-es-un-error/);
  });
});

describe("anchorPortListo", () => {
  it("espera la inicialización en curso en vez de tirar: la API ya escucha mientras el puerto arranca", async () => {
    process.env.ANCHOR_MODE = "real";
    process.env.DATABASE_URL = "file:./.data/test.sqlite";
    let terminar: (puerto: unknown) => void = () => {};
    createAnchorPort.mockReturnValue(
      new Promise((resolver) => {
        terminar = resolver;
      })
    );
    vi.resetModules();
    const { anchorPort, anchorPortListo, initAnchorPort } = await import("../src/lib/anchor.js");
    const real = { mode: "real" };

    void initAnchorPort();
    const listo = anchorPortListo();
    expect(() => anchorPort()).toThrow(/no está inicializado/);

    terminar(real);
    await expect(listo).resolves.toBe(real);
    await expect(anchorPortListo()).resolves.toBe(real);
  });

  it("sin initAnchorPort() tira igual que anchorPort()", async () => {
    vi.resetModules();
    const { anchorPortListo, anchorPortParaLeer } = await import("../src/lib/anchor.js");

    await expect(anchorPortListo()).rejects.toThrow(/no está inicializado/);
    await expect(anchorPortParaLeer()).rejects.toThrow(/no está inicializado/);
  });
});

describe("anchorPort", () => {
  it("tira si se llama antes de que initAnchorPort() haya corrido", async () => {
    vi.resetModules();
    const { anchorPort } = await import("../src/lib/anchor.js");

    expect(() => anchorPort()).toThrow(/no está inicializado/);
  });
});
