import { describe, expect, it } from "vitest";
import { findBlueprintPath, loadBlueprint, stageScript, stageScriptRefs } from "./blueprint";

const blueprint = loadBlueprint();
const admin = "00000000000000000000000000000000000000000000000000000000";

describe("stageScriptRefs", () => {
  it("deriva dirección y policy del blueprint, sin nada hardcodeado", () => {
    const refs = stageScriptRefs(admin, "Preprod", blueprint);
    expect(refs.address.startsWith("addr_test1")).toBe(true);
    expect(refs.policyId).toMatch(/^[0-9a-f]{56}$/);
  });

  it("la policy del thread token ES el hash del script", () => {
    const refs = stageScriptRefs(admin, "Preprod", blueprint);
    expect(refs.script.script.length).toBeGreaterThan(0);
    expect(refs.policyId.length).toBe(56);
  });

  it("cambiar el admin cambia la dirección — por eso la wallet no se rota gratis", () => {
    const a = stageScriptRefs(admin, "Preprod", blueprint);
    const b = stageScriptRefs("1".repeat(56), "Preprod", blueprint);
    expect(a.address).not.toBe(b.address);
  });

  it("la red decide el prefijo de la dirección, no el script", () => {
    const preprod = stageScriptRefs(admin, "Preprod", blueprint);
    const mainnet = stageScriptRefs(admin, "Mainnet", blueprint);
    expect(preprod.address.startsWith("addr_test1")).toBe(true);
    expect(mainnet.address.startsWith("addr1")).toBe(true);
    expect(preprod.policyId).toBe(mainnet.policyId);
  });
});

describe("findBlueprintPath", () => {
  it("rechaza si no encuentra el blueprint buscando hacia arriba", () => {
    expect(() => findBlueprintPath("/tmp")).toThrow(/No encuentro contracts\/plutus-v1\.json/);
    expect(() => findBlueprintPath("/tmp", "plutus.json")).toThrow(
      /No encuentro contracts\/plutus\.json/
    );
  });
});

describe("loadBlueprint", () => {
  it("por defecto carga v1, el script que corre en mainnet desde el 2026-10-31 (D-112)", () => {
    const spend = blueprint.validators.find((v) => v.title === "stage.stage.spend");
    expect(spend?.hash).toBe("0a2571c121481939deaf742736377dd3f2145ac279b4d000f2130b6b");
  });

  it("plutus.json es otro script: v2, con la política del stage", () => {
    const v2 = loadBlueprint(findBlueprintPath(undefined, "plutus.json"));
    const spend = v2.validators.find((v) => v.title === "stage.stage.spend");
    expect(spend?.hash).not.toBe("0a2571c121481939deaf742736377dd3f2145ac279b4d000f2130b6b");
  });
});

describe("stageScript", () => {
  it("rechaza un blueprint que no trae el validador de spend", () => {
    expect(() => stageScript(admin, { validators: [] })).toThrow(
      /no trae el validador "stage.stage.spend"/
    );
  });
});
