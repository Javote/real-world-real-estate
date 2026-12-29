import type { Esquemas } from "@plataforma/shared/http-api";
import { en } from "../../lib/arrays.js";

function mediana(ordenados: readonly number[]): number | null {
  if (ordenados.length === 0) return null;
  const mitad = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 === 0
    ? (en(ordenados, mitad - 1) + en(ordenados, mitad)) / 2
    : en(ordenados, mitad);
}

/** Los minutos entre registrar la aceptación y su bloque. Una duración negativa no es una muestra. */
export function deLaReservaAlEscrow(
  eventos: readonly { createdAt: Date; blockTimestamp: Date }[]
): typeof Esquemas.DeLaReservaAlEscrow.Type {
  const minutos = eventos
    .map((e) => (e.blockTimestamp.getTime() - e.createdAt.getTime()) / 60_000)
    .filter((m) => m >= 0)
    .sort((a, b) => a - b);
  return {
    sampleSize: minutos.length,
    medianMinutes: mediana(minutos),
    maxMinutes: minutos.at(-1) ?? null,
    withBlockTimestampCount: minutos.length
  };
}
