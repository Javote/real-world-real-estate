import {
  CML,
  credentialToAddress,
  credentialToRewardAddress,
  generatePrivateKey,
  getAddressDetails,
  type Network,
  signData,
  toPublicKey
} from "@lucid-evolution/lucid";
import { describe, expect, it } from "vitest";
import { verificarWallet } from "./wallet-ajena";

const MENSAJE = "PropNexus wallet link";
const enHex = (texto: string) => Buffer.from(texto, "utf8").toString("hex");
const hashDe = (privada: string) => CML.PublicKey.from_bech32(toPublicKey(privada)).hash().to_hex();

function wallet(red: Network = "Preprod") {
  const privada = generatePrivateKey();
  const keyHash = hashDe(privada);
  const bech32 = credentialToAddress(red, { type: "Key", hash: keyHash });
  const address = getAddressDetails(bech32).address.hex;
  const firmar = (mensaje = MENSAJE) => ({
    address,
    ...signData(address, enHex(mensaje), privada)
  });
  return { privada, keyHash, bech32, address, firmar };
}

describe("verificarWallet: la firma de datos de una wallet del navegador (CIP-30)", () => {
  it("devuelve la clave de pago y la dirección de quien firmó", async () => {
    const w = wallet();
    expect(await verificarWallet(w.firmar(), MENSAJE, false)).toEqual({
      keyHash: w.keyHash,
      address: w.bech32
    });
  });

  it("en mainnet, solo una dirección de mainnet, y al revés", async () => {
    const [preprod, mainnet] = [wallet(), wallet("Mainnet")];
    expect(await verificarWallet(mainnet.firmar(), MENSAJE, true)).not.toBeNull();
    expect(await verificarWallet(preprod.firmar(), MENSAJE, true)).toBeNull();
    expect(await verificarWallet(mainnet.firmar(), MENSAJE, false)).toBeNull();
  });

  it("otro mensaje no verifica: una firma vieja no sirve para un challenge nuevo", async () => {
    expect(await verificarWallet(wallet().firmar("otro"), MENSAJE, false)).toBeNull();
  });

  it("la firma de una clave no vale para la dirección de otra", async () => {
    const [una, otra] = [wallet(), wallet()];
    expect(
      await verificarWallet({ ...una.firmar(), address: otra.address }, MENSAJE, false)
    ).toBeNull();
    const ajena = signData(otra.address, enHex(MENSAJE), una.privada);
    expect(await verificarWallet({ address: otra.address, ...ajena }, MENSAJE, false)).toBeNull();
  });

  it("una dirección de script o de stake no es de una persona que firme transacciones", async () => {
    const w = wallet();
    const script = credentialToAddress("Preprod", { type: "Script", hash: w.keyHash });
    const stake = credentialToRewardAddress("Preprod", { type: "Key", hash: w.keyHash });
    for (const bech32 of [script, stake]) {
      const { hex } = getAddressDetails(bech32).address;
      const firma = signData(hex, enHex(MENSAJE), w.privada);
      expect(await verificarWallet({ address: hex, ...firma }, MENSAJE, false)).toBeNull();
    }
  });

  it("lo que no es una firma no tira: no verifica", async () => {
    const w = wallet();
    expect(await verificarWallet({ ...w.firmar(), signature: "00" }, MENSAJE, false)).toBeNull();
    expect(await verificarWallet({ ...w.firmar(), address: "zz" }, MENSAJE, false)).toBeNull();
  });
});
