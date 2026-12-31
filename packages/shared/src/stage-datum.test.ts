import { describe, expect, it } from "vitest";
import { TOTAL_WEIGHT_BPS } from "./avance";
import { MAX_FIRMANTES, signerSetSchema } from "./firmantes";
import {
  buildStageDatum,
  COMMITMENT_HEX_LENGTH,
  canCompleteWithEvidence,
  elOperadorPuedeFirmar,
  firmasSuficientes,
  hexToRef,
  isValidInitialDatum,
  MAX_REF_BYTES,
  plazoVencido,
  politicaDeLaEtapa,
  politicaDeUnaClave,
  refToHex,
  stagePolicySchema
} from "./stage-datum";

const fuente = {
  id: "clh3k9x0000008l3fabc1234",
  projectId: "clh3k9x0000008l3fdef5678",
  sequenceOrder: 1,
  validationCritical: true,
  state: "Pending" as const
};

const root = "a".repeat(COMMITMENT_HEX_LENGTH);

describe("refToHex", () => {
  it("va y vuelve sin perder nada", () => {
    expect(hexToRef(refToHex(fuente.id))).toBe(fuente.id);
  });

  it("produce dos caracteres hex por byte", () => {
    expect(refToHex("abc")).toBe("616263");
  });

  it("rechaza una ref más larga que un asset name", () => {
    expect(() => refToHex("x".repeat(MAX_REF_BYTES + 1))).toThrow();
    expect(refToHex("x".repeat(MAX_REF_BYTES))).toHaveLength(MAX_REF_BYTES * 2);
  });

  it("rechaza lo que no sea ASCII imprimible", () => {
    expect(() => refToHex("con espacio")).toThrow();
    expect(() => refToHex("acentué")).toThrow();
    expect(() => refToHex("")).toThrow();
  });
});

describe("hexToRef", () => {
  it("rechaza hex con caracteres que no son 0-9a-f", () => {
    expect(() => hexToRef("zz")).toThrow();
  });

  it("rechaza un largo impar", () => {
    expect(() => hexToRef("616")).toThrow();
  });

  it("rechaza el string vacío — igual que refToHex('')", () => {
    expect(() => hexToRef("")).toThrow();
  });

  it("rechaza más de 32 bytes (el tope del asset name)", () => {
    expect(() => hexToRef("aa".repeat(MAX_REF_BYTES + 1))).toThrow();
    expect(hexToRef(refToHex("x".repeat(MAX_REF_BYTES)))).toHaveLength(MAX_REF_BYTES);
  });

  it("va y vuelve con un cuid2 real", () => {
    expect(hexToRef(refToHex(fuente.id))).toBe(fuente.id);
  });
});

describe("buildStageDatum", () => {
  it("produce el datum de un stage recién creado", () => {
    const datum = buildStageDatum(fuente);
    expect(datum.state).toBe("Pending");
    expect(datum.evidenceRoot).toBe("");
    expect(datum.completedAt).toBe(0);
    expect(isValidInitialDatum(datum)).toBe(true);
  });

  it("rechaza un sequenceOrder que no sea positivo", () => {
    expect(() => buildStageDatum({ ...fuente, sequenceOrder: 0 })).toThrow();
  });

  it("rechaza un commitment que no sea SHA-256 en hex", () => {
    expect(() => buildStageDatum({ ...fuente, evidenceRoot: "abc" })).toThrow();
    expect(() => buildStageDatum({ ...fuente, evidenceRoot: root.toUpperCase() })).toThrow();
    expect(buildStageDatum({ ...fuente, evidenceRoot: root }).evidenceRoot).toBe(root);
  });

  it("no deja nacer un stage con evidencia o fecha ya puestas", () => {
    const datum = buildStageDatum({ ...fuente, evidenceRoot: root, completedAt: 5 });
    expect(isValidInitialDatum(datum)).toBe(false);
  });
});

describe("canCompleteWithEvidence", () => {
  it("exige commitment completo solo cuando el stage es crítico", () => {
    expect(canCompleteWithEvidence(true, root)).toBe(true);
    expect(canCompleteWithEvidence(true, "")).toBe(false);
    expect(canCompleteWithEvidence(true, "aabb")).toBe(false);
    expect(canCompleteWithEvidence(false, "")).toBe(true);
  });
});

describe("la política del stage (D-112): espejo de fsm.ak", () => {
  const a = "aa".repeat(28);
  const b = "bb".repeat(28);
  const c = "cc".repeat(28);
  const politica = {
    start: { keys: [a], threshold: 1 },
    review: { keys: [b], threshold: 1 },
    fallback: { keys: [c], threshold: 1 },
    deadline: 1000,
    weightBps: 1000
  };

  it.each([
    ["umbral 0", { keys: [a], threshold: 0 }],
    ["umbral mayor que las claves", { keys: [a], threshold: 2 }],
    ["sin claves", { keys: [], threshold: 1 }],
    ["una clave de 27 bytes", { keys: ["aa".repeat(27)], threshold: 1 }],
    ["una clave repetida", { keys: [a, a], threshold: 2 }],
    [
      "una clave más que el tope",
      {
        keys: Array.from({ length: MAX_FIRMANTES + 1 }, (_, i) =>
          i.toString(16).padStart(2, "0").repeat(28)
        ),
        threshold: 1
      }
    ]
  ])("un conjunto con %s no es válido", (_, conjunto) => {
    expect(signerSetSchema.safeParse(conjunto).success).toBe(false);
  });

  it("un 2-de-2 con claves distintas es válido", () => {
    expect(signerSetSchema.safeParse({ keys: [a, b], threshold: 2 }).success).toBe(true);
  });

  it.each([
    ["peso 0", { weightBps: 0 }],
    ["peso 10001", { weightBps: TOTAL_WEIGHT_BPS + 1 }],
    ["plazo negativo", { deadline: -1 }]
  ])("una política con %s no es válida", (_, cambio) => {
    expect(stagePolicySchema.safeParse({ ...politica, ...cambio }).success).toBe(false);
  });

  it("el datum lleva la política, y una política inválida no nace", () => {
    const datum = buildStageDatum({ ...fuente, policy: politica });
    expect(datum.policy).toEqual(politica);
    expect(isValidInitialDatum(datum)).toBe(true);
    expect(isValidInitialDatum({ ...datum, policy: { ...politica, weightBps: 0 } })).toBe(false);
    expect(buildStageDatum(fuente)).not.toHaveProperty("policy");
  });

  it("politicaDeUnaClave pone la misma clave en los tres conjuntos", () => {
    expect(politicaDeUnaClave(a, { weightBps: 2500 })).toEqual({
      start: { keys: [a], threshold: 1 },
      review: { keys: [a], threshold: 1 },
      fallback: { keys: [a], threshold: 1 },
      deadline: 0,
      weightBps: 2500
    });
    expect(politicaDeUnaClave(a, { weightBps: 1, deadline: 9 }).deadline).toBe(9);
    expect(() => politicaDeUnaClave(a, { weightBps: 0 })).toThrow();
  });

  it("plazoVencido: hay plazo y el momento más temprano ya lo pasó", () => {
    expect(plazoVencido(1000, 1001)).toBe(true);
    expect(plazoVencido(1000, 1000)).toBe(false);
    expect(plazoVencido(0, 5000)).toBe(false);
  });

  it("firmasSuficientes: start arranca, review juzga, fallback solo después del plazo", () => {
    expect(firmasSuficientes(politica, "InProgress", [a], false)).toBe(true);
    expect(firmasSuficientes(politica, "InProgress", [b], false)).toBe(false);
    expect(firmasSuficientes(politica, "Completed", [b], false)).toBe(true);
    expect(firmasSuficientes(politica, "Observed", [a], false)).toBe(false);
    expect(firmasSuficientes(politica, "Completed", [c], false)).toBe(false);
    expect(firmasSuficientes(politica, "Completed", [c], true)).toBe(true);
    expect(firmasSuficientes(politica, "Completed", [], true)).toBe(false);
    const dosDeDos = { ...politica, start: { keys: [a, b], threshold: 2 } };
    expect(firmasSuficientes(dosDeDos, "InProgress", [a], false)).toBe(false);
    expect(firmasSuficientes(dosDeDos, "InProgress", [b, a], false)).toBe(true);
  });

  it("politicaDeLaEtapa: lo que no se configura es el operador", () => {
    const delOperador = { keys: [a], threshold: 1 };
    expect(politicaDeLaEtapa({}, a, { weightBps: 1000 })).toEqual({
      start: delOperador,
      review: delOperador,
      fallback: delOperador,
      deadline: 0,
      weightBps: 1000
    });
    const otra = { keys: [b], threshold: 1 };
    expect(politicaDeLaEtapa({ review: otra }, a, { weightBps: 500, deadline: 7 })).toMatchObject({
      start: delOperador,
      review: otra,
      deadline: 7
    });
  });

  it("elOperadorPuedeFirmar: arranca y juzga él, o el respaldo cuando hay plazo", () => {
    const solo = { keys: [a], threshold: 1 };
    const otra = { keys: [b], threshold: 1 };
    const base = { start: solo, review: solo, fallback: solo, deadline: 0, weightBps: 1000 };
    expect(elOperadorPuedeFirmar(base, a)).toBe(true);
    expect(elOperadorPuedeFirmar({ ...base, start: otra }, a)).toBe(false);
    expect(elOperadorPuedeFirmar({ ...base, review: otra }, a)).toBe(false);
    expect(elOperadorPuedeFirmar({ ...base, start: otra, deadline: 9 }, a)).toBe(true);
    expect(elOperadorPuedeFirmar({ ...base, review: otra, deadline: 9 }, a)).toBe(true);
    expect(elOperadorPuedeFirmar({ ...base, review: otra, fallback: otra, deadline: 9 }, a)).toBe(
      false
    );
  });
});
