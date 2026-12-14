import { describe, expect, it } from "vitest";
import { relanzarRestriccionComoOrpc } from "../src/routes/_shared.js";

describe("relanzarRestriccionComoOrpc con un error que no es de restricción", () => {
  it("lo relanza tal cual, sin envolverlo", () => {
    const original = new Error("un fallo cualquiera, no una constraint");
    const errors = {
      RESOURCE_ALREADY_EXISTS: (opts: { message: string }) => new Error(opts.message),
      RELATED_RESOURCE_NOT_FOUND: (opts: { message: string }) => new Error(opts.message)
    };

    expect(() => relanzarRestriccionComoOrpc(original, errors)).toThrow(original);
  });
});
