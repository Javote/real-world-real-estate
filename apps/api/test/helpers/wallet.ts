import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { isoCBOR } from "@simplewebauthn/server/helpers";

// Una wallet de software: lo que devuelve `signData` del navegador (CIP-30, CIP-8), sin importar Lucid
// (D-014). Las claves son fijas y de prueba; el hash de cada una (blake2b-224) lo calculó Lucid una vez,
// porque Node no trae ese largo.
const PKCS8_ED25519 = Buffer.from("302e020100300506032b657004220420", "hex");
const HASHES = {
  1: "0d6a577e9441ad8ed9663931906e4d43ece8f82c712b1d0235affb06",
  2: "008b47844d92812fc30d1f0ac9b6fbf38778ccba9db8312ad9079079",
  3: "8a95c8ed588306ea88860b54eb0c65e77dfab999789cc5e6ca008799"
} as const;

const cbor = (valor: unknown) =>
  Buffer.from(isoCBOR.encode(valor as Parameters<typeof isoCBOR.encode>[0]));

export function walletDePrueba(n: keyof typeof HASHES, red: "testnet" | "mainnet" = "testnet") {
  const privada = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519, Buffer.alloc(32, n)]),
    format: "der",
    type: "pkcs8"
  });
  const publica = createPublicKey(privada).export({ format: "der", type: "spki" }).subarray(-32);
  const keyHash = HASHES[n];
  // Dirección enterprise: el encabezado (tipo 6 y la red) y la clave de pago.
  const address = `${red === "mainnet" ? "61" : "60"}${keyHash}`;

  return {
    keyHash,
    address,
    firmar(message: string) {
      const payload = new Uint8Array(Buffer.from(message, "utf8"));
      const protegido = new Uint8Array(
        cbor(
          new Map<unknown, unknown>([
            [1, -8],
            ["address", new Uint8Array(Buffer.from(address, "hex"))]
          ])
        )
      );
      const firma = sign(
        null,
        cbor(["Signature1", protegido, new Uint8Array(0), payload]),
        privada
      );
      return {
        message,
        address,
        signature: cbor([
          protegido,
          new Map([["hashed", false]]),
          payload,
          new Uint8Array(firma)
        ]).toString("hex"),
        key: cbor(
          new Map<unknown, unknown>([
            [1, 1],
            [3, -8],
            [-1, 6],
            [-2, new Uint8Array(publica)]
          ])
        ).toString("hex")
      };
    }
  };
}
