import { createHash } from "node:crypto";
import {
  detectarTipoDeEvidencia,
  type EvidenceMime,
  type EvidenceRejectionCode,
  type MerkleStep,
  merkleProof
} from "@plataforma/shared";
import { Esquemas } from "@plataforma/shared/http-api";
import { Option, Schema } from "effect";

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

/**
 * Qué archivos del lote entran. Cada rechazo es de uno solo y lleva su posición en lo que se mandó: el
 * tipo real por los primeros bytes, y el repetido, en la etapa o en el mismo lote.
 */
export function clasificar<
  C extends { cabecera: ArrayLike<number>; declarado: string; sha256: string }
>(lote: readonly C[], existentes: ReadonlySet<string>) {
  const aceptados: (C & { tipo: EvidenceMime })[] = [];
  const rechazados: { index: number; code: EvidenceRejectionCode }[] = [];
  const vistos = new Set<string>();
  for (const [index, candidato] of lote.entries()) {
    const tipo = detectarTipoDeEvidencia(candidato.cabecera);
    if (tipo === null || tipo !== candidato.declarado) {
      rechazados.push({ index, code: "UNSUPPORTED_FILE_TYPE" });
    } else if (existentes.has(candidato.sha256)) {
      rechazados.push({ index, code: "EVIDENCE_ALREADY_IN_STAGE" });
    } else if (vistos.has(candidato.sha256)) {
      rechazados.push({ index, code: "DUPLICATE_FILE_IN_BATCH" });
    } else {
      vistos.add(candidato.sha256);
      aceptados.push({ ...candidato, tipo });
    }
  }
  return { aceptados, rechazados };
}

const comoMotivo = Schema.decodeUnknownOption(Esquemas.MotivoSinArrancar);

/** Por qué la etapa sigue `Pending` con evidencia nueva, si es el plazo o el hilo. */
export const motivoSinArrancar = (arranque: { ok: true } | { ok: false; code: string } | null) =>
  arranque?.ok === false ? Option.getOrNull(comoMotivo(arranque.code)) : null;
