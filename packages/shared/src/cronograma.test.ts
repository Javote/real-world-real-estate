import { describe, expect, it } from "vitest";
import { montosPorEtapa } from "./cronograma";
import { DEFAULT_STAGE_CATALOG } from "./stage";

const suma = (montos: readonly number[]) => montos.reduce((a, b) => a + b, 0);

describe("montosPorEtapa", () => {
  it("diez etapas iguales: una décima parte cada una (captura 40)", () => {
    const pesos = DEFAULT_STAGE_CATALOG.map((e) => e.weightBps);
    expect(montosPorEtapa(28_500_000, pesos)).toEqual(Array(10).fill(2_850_000));
  });

  it("cada monto sigue el peso de su etapa", () => {
    expect(montosPorEtapa(10_000_000, [2500, 5000, 2500])).toEqual([
      2_500_000, 5_000_000, 2_500_000
    ]);
  });

  it("la última absorbe el redondeo: siempre suman el total, sin fracciones", () => {
    const montos = montosPorEtapa(100, [3333, 3333, 3334]);
    expect(montos).toEqual([33, 33, 34]);

    for (const total of [1, 7, 9_999_999, 12_345_678]) {
      const parte = montosPorEtapa(total, [1, 3333, 1666, 5000]);
      expect(suma(parte)).toBe(total);
      expect(parte.every((m) => Number.isInteger(m) && m >= 0)).toBe(true);
    }
  });

  it("no pierde precisión con un total que multiplicado por el peso no entra en un double", () => {
    const total = Number.MAX_SAFE_INTEGER;
    const montos = montosPorEtapa(total, [3333, 6667]);
    expect(montos[0]).toBe(Number((BigInt(total) * 3333n) / 10_000n));
    expect(suma(montos)).toBe(total);
  });

  it("pesos que no suman 10000 se reparten igual sobre su suma", () => {
    expect(montosPorEtapa(900, [1000, 1000, 1000])).toEqual([300, 300, 300]);
  });

  it("sin etapas no hay montos, y con todos los pesos en cero el total queda en la última", () => {
    expect(montosPorEtapa(500, [])).toEqual([]);
    expect(montosPorEtapa(500, [0, 0])).toEqual([0, 500]);
  });
});
