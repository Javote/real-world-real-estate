import { describe, expect, it } from "vitest";
import { avanceDeEtapas } from "./avance";

describe("avanceDeEtapas (D-112)", () => {
  it("pondera por el peso de cada etapa, no por la cantidad", () => {
    expect(
      avanceDeEtapas([
        { state: "Completed", weightBps: 7000 },
        { state: "InProgress", weightBps: 2000 },
        { state: "Pending", weightBps: 1000 }
      ])
    ).toBe(70);
  });

  it("con pesos iguales es completadas sobre total, como antes", () => {
    expect(
      avanceDeEtapas([
        { state: "Completed", weightBps: 1000 },
        { state: "Observed", weightBps: 1000 },
        { state: "Pending", weightBps: 1000 }
      ])
    ).toBe(33);
  });

  it("sin etapas, o sin peso, es 0", () => {
    expect(avanceDeEtapas([])).toBe(0);
    expect(avanceDeEtapas([{ state: "Completed", weightBps: 0 }])).toBe(0);
  });
});
