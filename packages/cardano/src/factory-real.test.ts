import { describe, expect, it, vi } from "vitest";

const fromPrivateKey = vi.fn();
const lucidMock = { selectWallet: { fromPrivateKey } };
const Lucid = vi.fn().mockResolvedValue(lucidMock);
function Blockfrost(this: { url: string; apiKey: string }, url: string, apiKey: string) {
  this.url = url;
  this.apiKey = apiKey;
}
const BlockfrostMock = vi.fn(Blockfrost);
function Koios(this: { url: string }, url: string) {
  this.url = url;
}
const KoiosMock = vi.fn(Koios);

vi.mock("@lucid-evolution/lucid", () => ({ Lucid, Blockfrost: BlockfrostMock, Koios: KoiosMock }));

const create = vi.fn().mockResolvedValue({
  walletAddress: "addr_test1vwallet",
  address: "addr_test1vscript",
  addressV2: "addr_test1vscriptv2",
  publishReferenceScript: vi.fn(async (version: "v1" | "v2") => ({
    version,
    outputRef: `${version === "v1" ? "a".repeat(64) : "b".repeat(64)}#0`,
    txid: null,
    lovelace: 2_000_000n
  }))
});

vi.mock("./real.js", () => ({ LucidAnchorAdapter: { create } }));

const { createAnchorPort, publicarReferenceScript } = await import("./factory");

describe("crearAdaptadorReal — el cableado, con Lucid mockeado", () => {
  it("arma Blockfrost con la URL default de Preprod y selecciona la wallet con la clave dada", async () => {
    const puerto = await createAnchorPort({
      mode: "real",
      blockfrostApiKey: "clave-api",
      privateKey: "clave-privada"
    });

    expect(BlockfrostMock).toHaveBeenCalledWith(
      "https://cardano-preprod.blockfrost.io/api/v0",
      "clave-api"
    );
    expect(Lucid).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.any(String) }),
      "Preprod"
    );
    expect(fromPrivateKey).toHaveBeenCalledWith("clave-privada");
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ lucid: lucidMock, network: "Preprod" })
    );
    expect(puerto).toBe(await create.mock.results[0]?.value);
  });

  it("Mainnet arma Blockfrost con la URL default de mainnet (D-013)", async () => {
    await createAnchorPort({
      mode: "real",
      network: "Mainnet",
      blockfrostApiKey: "k",
      privateKey: "s"
    });

    expect(BlockfrostMock).toHaveBeenCalledWith(
      "https://cardano-mainnet.blockfrost.io/api/v0",
      "k"
    );
    expect(Lucid).toHaveBeenLastCalledWith(
      expect.objectContaining({ url: expect.any(String) }),
      "Mainnet"
    );
  });

  it("una blockfrostUrl explícita pisa la default de la red", async () => {
    await createAnchorPort({
      mode: "real",
      network: "Preview",
      blockfrostApiKey: "k",
      privateKey: "s",
      blockfrostUrl: "https://devnet.local/api/v0"
    });

    expect(BlockfrostMock).toHaveBeenCalledWith("https://devnet.local/api/v0", "k");
  });

  it("Custom sin blockfrostUrl explícita rechaza — no hay default para esa red", async () => {
    await expect(
      createAnchorPort({ mode: "real", network: "Custom", blockfrostApiKey: "k", privateKey: "s" })
    ).rejects.toThrow(/No hay URL de Blockfrost/);
  });

  it("con CARDANO_PROVIDER=koios arma Koios con la URL de la red y no pide clave de Blockfrost", async () => {
    BlockfrostMock.mockClear();
    await createAnchorPort({ mode: "real", provider: "koios", privateKey: "s" });

    expect(KoiosMock).toHaveBeenCalledWith("https://preprod.koios.rest/api/v1");
    expect(BlockfrostMock).not.toHaveBeenCalled();
    expect(create).toHaveBeenLastCalledWith(
      expect.objectContaining({ koios: { url: "https://preprod.koios.rest/api/v1" } })
    );
  });

  it("Koios en Mainnet usa la URL de mainnet", async () => {
    await createAnchorPort({
      mode: "real",
      provider: "koios",
      network: "Mainnet",
      privateKey: "s"
    });

    expect(KoiosMock).toHaveBeenLastCalledWith("https://api.koios.rest/api/v1");
  });

  it("un proveedor que no existe rechaza antes de cargar nada", async () => {
    await expect(
      createAnchorPort({ mode: "real", provider: "ogmios", privateKey: "s" })
    ).rejects.toThrow(/CARDANO_PROVIDER="ogmios" no existe/);
  });

  it("Koios en Custom rechaza — no hay URL pública para esa red", async () => {
    await expect(
      createAnchorPort({ mode: "real", provider: "koios", network: "Custom", privateKey: "s" })
    ).rejects.toThrow(/No hay URL de Koios/);
  });

  it("publicarReferenceScript publica v1 y v2, y devuelve datos planos, no la instancia de Lucid", async () => {
    const resultado = await publicarReferenceScript({
      mode: "real",
      blockfrostApiKey: "k",
      privateKey: "s"
    });

    expect(resultado).toEqual({
      walletAddress: "addr_test1vwallet",
      publicaciones: [
        {
          version: "v1",
          outputRef: `${"a".repeat(64)}#0`,
          txid: null,
          lovelace: 2_000_000n,
          scriptAddress: "addr_test1vscript"
        },
        {
          version: "v2",
          outputRef: `${"b".repeat(64)}#0`,
          txid: null,
          lovelace: 2_000_000n,
          scriptAddress: "addr_test1vscriptv2"
        }
      ]
    });
  });
});
