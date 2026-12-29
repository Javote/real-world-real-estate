import type { Esquemas } from "@plataforma/shared/http-api";

type DeclaredValue = typeof Esquemas.ValorDeclarado.Type;

export const suma = (valores: readonly number[]): number => valores.reduce((a, b) => a + b, 0);

/** La suma por moneda, sin convertir, en el orden en que aparecen. */
export function sumaPorMoneda(filas: readonly DeclaredValue[]): DeclaredValue[] {
  const porMoneda = new Map<string, number>();
  for (const { currency, totalMinorUnits } of filas) {
    porMoneda.set(currency, (porMoneda.get(currency) ?? 0) + totalMinorUnits);
  }
  return [...porMoneda].map(([currency, totalMinorUnits]) => ({ currency, totalMinorUnits }));
}

/** Una proporción, o `null` sin denominador: "no hay datos" no es 0 ni 100% (regla 17). */
export function tasa(numerador: number, denominador: number): number | null {
  return denominador === 0 ? null : numerador / denominador;
}

/**
 * Promedio simple de las tasas que existen (SPEC-504): una unidad no pesa más por tener más stages, y
 * una sin denominador no entra.
 */
export function promedio(tasas: readonly (number | null)[]): number | null {
  const conDatos = tasas.filter((t): t is number => t !== null);
  if (conDatos.length === 0) return null;
  return suma(conDatos) / conDatos.length;
}
