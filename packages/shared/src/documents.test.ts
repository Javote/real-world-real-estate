import { describe, expect, it } from "vitest";
import { evidenciaSinAtribuir } from "./documents";

describe("evidenciaSinAtribuir (D-028)", () => {
  it.each([
    [true, null, true],
    [true, undefined, true],
    [true, "   ", true],
    [true, "Municipalidad", false],
    [false, null, false],
    [false, "Municipalidad", false]
  ])("authoritative=%s, issuingAuthority=%j → %s", (authoritative, issuingAuthority, esperado) => {
    expect(evidenciaSinAtribuir({ authoritative, issuingAuthority })).toBe(esperado);
  });
});
