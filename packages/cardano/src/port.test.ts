import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { createAnchorPort } from "./factory";
import { AnchorConfigError, causaDeFondo } from "./port";

describe("causaDeFondo", () => {
  it("de lo que no es un Error, su texto", () => {
    expect(causaDeFondo("boom")).toBe("boom");
    expect(causaDeFondo(null)).toBe("null");
  });

  it("de un Error sin causa, su mensaje", () => {
    expect(causaDeFondo(new Error("falta la clave"))).toBe("falta la clave");
  });

  it("de una cadena de causas, la de más adentro con su código", () => {
    const red = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
    const error = new Error("Transport error", {
      cause: new TypeError("fetch failed", { cause: red })
    });

    expect(causaDeFondo(error)).toBe("ECONNRESET: read ECONNRESET");
  });

  it("una causa que se apunta a sí misma no la cuelga", () => {
    const error = new Error("circular");
    error.cause = error;

    expect(causaDeFondo(error)).toBe("circular");
  });

  it("encuentra la de un error real del Koios de Lucid, que la envuelve en causas de Effect", async () => {
    const servidor = createServer();
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    const { port } = servidor.address() as AddressInfo;
    await new Promise((cerrado) => servidor.close(cerrado));

    const { Koios } = await import("@lucid-evolution/lucid");
    const error = await new Koios(`http://127.0.0.1:${port}`)
      .getUtxos("addr_test1vz")
      .catch((e: unknown) => e);

    expect(String(error)).toMatch(/Transport error/);
    expect(causaDeFondo(error)).toMatch(/^ECONNREFUSED/);
  }, 30_000);
});

describe("AnchorConfigError", () => {
  it.each([
    ["el modo no existe", { mode: "otro" }],
    ["la red no existe", { mode: "real", network: "Marte" }],
    ["el proveedor no existe", { mode: "real", provider: "otro" }],
    ["falta la clave del proveedor", { mode: "real" }],
    ["falta la clave de la wallet", { mode: "real", provider: "koios" }],
    ["la red no tiene Koios", { mode: "real", network: "Custom", provider: "koios" }],
    ["la red no tiene Blockfrost", { mode: "real", network: "Custom" }]
  ])("lo tira la fábrica cuando %s", async (_caso, opciones) => {
    await expect(createAnchorPort(opciones)).rejects.toBeInstanceOf(AnchorConfigError);
  });
});
