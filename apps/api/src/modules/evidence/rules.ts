import { createHash } from "node:crypto";
import { type MerkleStep, merkleProof } from "@plataforma/shared";
import { Esquemas } from "@plataforma/shared/http-api";
import { Schema } from "effect";

const esSha256 = Schema.is(Esquemas.Sha256Hex);

const sha256Pair = (a: string, b: string) =>
  createHash("sha256")
    .update(Buffer.from(a + b, "hex"))
    .digest("hex");

/** El camino de una hoja a la raíz; `null` si no está, o si alguna guardada no es un hash: no se prueba sobre basura. */
export const caminoDe = (hojas: readonly string[], hoja: string): MerkleStep[] | null =>
  hojas.includes(hoja) && hojas.every((h) => esSha256(h))
    ? merkleProof(hojas, hoja, sha256Pair)
    : null;

/** Una autoridad vacía es ninguna; la que no vino, no se toca. */
export function conAutoridadNormalizada<T extends { issuingAuthority?: string | null }>(cambio: T) {
  if (cambio.issuingAuthority === undefined) return cambio;
  return { ...cambio, issuingAuthority: cambio.issuingAuthority?.trim() || null };
}
