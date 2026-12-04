import { describe, expect, it } from "vitest";
import { mensajeDelLote, VERSION_DEL_MENSAJE } from "./firma-de-evidencia";

describe("mensajeDelLote (D-112)", () => {
  it("la versión, la etapa y cada hash, una línea cada uno y en el orden en que se mandan", () => {
    expect(mensajeDelLote("s1", ["a".repeat(64), "b".repeat(64)])).toBe(
      `${VERSION_DEL_MENSAJE}\ns1\n${"a".repeat(64)}\n${"b".repeat(64)}`
    );
  });

  it("otro orden u otra etapa es otro mensaje", () => {
    const hashes = ["a".repeat(64), "b".repeat(64)];
    expect(mensajeDelLote("s1", hashes)).not.toBe(mensajeDelLote("s1", [...hashes].reverse()));
    expect(mensajeDelLote("s1", hashes)).not.toBe(mensajeDelLote("s2", hashes));
  });
});
