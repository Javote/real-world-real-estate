import { describe, expect, it } from "vitest";
import { npsSummarySchema } from "./nps";

describe("npsSummarySchema", () => {
  it("score null sin respuestas: no es lo mismo que 0", () => {
    const vacio = {
      promoters: 0,
      passives: 0,
      detractors: 0,
      responseCount: 0,
      sentCount: 0,
      score: null,
      minimumResponses: 30,
      belowMinimum: true
    };
    expect(npsSummarySchema.safeParse(vacio).success).toBe(true);
    expect(npsSummarySchema.safeParse({ ...vacio, score: 101 }).success).toBe(false);
  });
});
