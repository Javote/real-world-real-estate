import { describe, expect, it } from "vitest";
import { notaryKpisSchema, pendingDossierSchema } from "./panels";

describe("notaryKpisSchema", () => {
  it("los cuatro campos son nullable", () => {
    expect(
      notaryKpisSchema.safeParse({
        pendingDossiers: null,
        verified: null,
        signed: null,
        unitsUnderReview: null
      }).success
    ).toBe(true);
  });
});

describe("pendingDossierSchema", () => {
  it("completeness está acotado a 0-100", () => {
    expect(
      pendingDossierSchema.safeParse({
        dossierId: "d1",
        unitLabel: "A-101",
        investorName: "Inversor Uno",
        completeness: 60
      }).success
    ).toBe(true);
    expect(
      pendingDossierSchema.safeParse({
        dossierId: "d1",
        unitLabel: "A-101",
        investorName: "Inversor Uno",
        completeness: -1
      }).success
    ).toBe(false);
  });
});
