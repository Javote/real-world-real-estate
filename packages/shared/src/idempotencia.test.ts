import { describe, expect, it } from "vitest";
import { esClaveDeIdempotencia, IDEMPOTENCY_HEADER } from "./idempotencia";

describe("la clave de idempotencia (SPEC-701 R3)", () => {
  it("el header es el de la convención", () => {
    expect(IDEMPOTENCY_HEADER).toBe("Idempotency-Key");
  });

  it("acepta un UUID y lo que manda un agente", () => {
    expect(esClaveDeIdempotencia("0b6f8a52-3c1e-4d0f-9a43-6f2a1d9e7b10")).toBe(true);
    expect(esClaveDeIdempotencia("alta:proyecto.1_A")).toBe(true);
    expect(esClaveDeIdempotencia("a".repeat(128))).toBe(true);
  });

  it("rechaza la vacía, la larga y la que trae espacios u otros caracteres", () => {
    expect(esClaveDeIdempotencia("")).toBe(false);
    expect(esClaveDeIdempotencia("a".repeat(129))).toBe(false);
    expect(esClaveDeIdempotencia("con espacio")).toBe(false);
    expect(esClaveDeIdempotencia("clave/ruta")).toBe(false);
    expect(esClaveDeIdempotencia("ñ")).toBe(false);
  });
});
