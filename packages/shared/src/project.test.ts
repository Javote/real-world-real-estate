import { describe, expect, it } from "vitest";
import {
  createDeveloperProjectSchema,
  developerProjectCreateResultSchema,
  developerProjectDetailSchema,
  developerProjectListItemSchema,
  estadoDelProyecto,
  geocodeQuerySchema,
  geocodeResultSchema,
  PROJECT_STATUSES,
  projectCoverResultSchema,
  projectListItemSchema,
  projectSchema
} from "./project";
import { STAGE_STATES } from "./stage";

const proyecto = {
  id: "p1",
  name: "Torre Norte",
  slug: "torre-norte",
  address: null,
  city: "CABA",
  country: "AR",
  latitude: null,
  longitude: null,
  totalUnits: 10,
  estimatedDelivery: null,
  status: "planning" as const,
  organizationId: null,
  coverUpdatedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
};

const stage = {
  id: "s1",
  projectId: "p1",
  name: "Cimentación",
  sequenceOrder: 1,
  state: "Pending" as const,
  validationCritical: true,
  weightBps: 1000,
  certifiedAt: null,
  certifiedById: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
};

const anchor = {
  id: "e1",
  projectId: "p1",
  stageId: "s1",
  evidenceId: null,
  referenceId: null,
  eventIndex: 0,
  eventType: "STAGE_CREATED" as const,
  fromState: null,
  toState: "Pending" as const,
  commitment: null,
  status: "Confirmed" as const,
  txid: "a".repeat(64),
  network: "Preprod",
  outputRef: `${"a".repeat(64)}#0`,
  blockTimestamp: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
};

describe("estadoDelProyecto", () => {
  it("sale de las etapas: ninguna arrancada, todas certificadas, o en obra", () => {
    expect(estadoDelProyecto([])).toBe("planning");
    expect(estadoDelProyecto(["Pending", "Pending"])).toBe("planning");
    expect(estadoDelProyecto(["InProgress", "Pending"])).toBe("in_progress");
    expect(estadoDelProyecto(["Observed"])).toBe("in_progress");
    expect(estadoDelProyecto(["Completed", "Pending"])).toBe("in_progress");
    expect(estadoDelProyecto(["Completed", "Completed"])).toBe("completed");
  });

  it("el enum es exactamente lo que producen las etapas", () => {
    const producidos = new Set(
      [[], ...STAGE_STATES.flatMap((a) => STAGE_STATES.map((b) => [a, b]))].map((e) =>
        estadoDelProyecto(e)
      )
    );

    expect(producidos).toEqual(new Set(PROJECT_STATUSES));
  });
});

describe("createDeveloperProjectSchema", () => {
  const base = { name: "Torre Norte", slug: "torre-norte" };

  it("exige latitude y longitude — el punto del Map preview (D-097)", () => {
    expect(createDeveloperProjectSchema.safeParse(base).success).toBe(false);
    expect(createDeveloperProjectSchema.safeParse({ ...base, latitude: -34.6 }).success).toBe(
      false
    );
    expect(
      createDeveloperProjectSchema.safeParse({ ...base, latitude: -34.6, longitude: -58.4 }).success
    ).toBe(true);
  });

  it("rechaza coordenadas fuera de rango y status", () => {
    expect(
      createDeveloperProjectSchema.safeParse({ ...base, latitude: -34.6, longitude: 181 }).success
    ).toBe(false);
    expect(
      createDeveloperProjectSchema.safeParse({
        ...base,
        latitude: -34.6,
        longitude: -58.4,
        status: "planning"
      }).success
    ).toBe(false);
  });

  it("stages: diez etapas cuyos pesos suman 10000 (D-112)", () => {
    const punto = { ...base, latitude: -34.6, longitude: -58.4 };
    const pesos = (lista: number[]) => ({
      ...punto,
      stages: lista.map((weightBps) => ({ weightBps }))
    });
    expect(createDeveloperProjectSchema.safeParse(pesos(Array(10).fill(1000))).success).toBe(true);
    expect(
      createDeveloperProjectSchema.safeParse(pesos([...Array(9).fill(1000), 900])).success
    ).toBe(false);
    expect(createDeveloperProjectSchema.safeParse(pesos(Array(9).fill(1000))).success).toBe(false);
  });
});

describe("geocodeQuerySchema y geocodeResultSchema", () => {
  it("la query recorta y exige entre 3 y 200 caracteres", () => {
    expect(geocodeQuerySchema.parse({ q: "  Av. del Libertador 7200  " }).q).toBe(
      "Av. del Libertador 7200"
    );
    expect(geocodeQuerySchema.safeParse({ q: "ab" }).success).toBe(false);
    expect(geocodeQuerySchema.safeParse({ q: "x".repeat(201) }).success).toBe(false);
  });

  it("el resultado es un punto con etiqueta, o null", () => {
    expect(
      geocodeResultSchema.safeParse({
        match: { latitude: -34.547, longitude: -58.46, label: "Av. del Libertador 7200, CABA" }
      }).success
    ).toBe(true);
    expect(geocodeResultSchema.safeParse({ match: null }).success).toBe(true);
    expect(
      geocodeResultSchema.safeParse({ match: { latitude: 100, longitude: 0, label: "x" } }).success
    ).toBe(false);
  });
});

describe("projectSchema y sus extensiones", () => {
  it("acepta la fila completa, con organizationId nullable", () => {
    expect(projectSchema.safeParse(proyecto).success).toBe(true);
  });

  it("coverUpdatedAt es la versión de la portada, o null sin portada (D-099)", () => {
    const conPortada = projectSchema.parse({ ...proyecto, coverUpdatedAt: "2026-09-30T12:00:00Z" });
    expect(conPortada.coverUpdatedAt).toEqual(new Date("2026-09-30T12:00:00Z"));
    expect(projectSchema.safeParse({ ...proyecto, coverStorageRef: "cover/x" }).success).toBe(
      false
    );
  });

  it("projectCoverResultSchema devuelve solo la versión nueva", () => {
    expect(
      projectCoverResultSchema.safeParse({ coverUpdatedAt: "2026-09-30T12:00:00Z" }).success
    ).toBe(true);
    expect(
      projectCoverResultSchema.safeParse({
        coverUpdatedAt: "2026-09-30T12:00:00Z",
        storageRef: "cover/x"
      }).success
    ).toBe(false);
  });

  it("projectListItemSchema extiende con las etapas", () => {
    expect(projectListItemSchema.safeParse({ ...proyecto, stages: [stage] }).success).toBe(true);
  });
});

describe("developerProjectListItemSchema", () => {
  it("priceFromMinorUnits es null si no hay moneda única", () => {
    expect(
      developerProjectListItemSchema.safeParse({
        ...proyecto,
        stageCount: 10,
        progress: 30,
        priceFromMinorUnits: null,
        priceCurrency: null
      }).success
    ).toBe(true);
  });
});

describe("developerProjectDetailSchema", () => {
  it("trae stages y evidenceCount", () => {
    expect(
      developerProjectDetailSchema.safeParse({ ...proyecto, stages: [stage], evidenceCount: 3 })
        .success
    ).toBe(true);
  });
});

describe("developerProjectCreateResultSchema", () => {
  it("cada stage del template trae su mint, aunque haya fallado (D-059)", () => {
    expect(
      developerProjectCreateResultSchema.safeParse({
        ...proyecto,
        stages: [{ ...stage, anchor: { ...anchor, status: "Failed" as const } }]
      }).success
    ).toBe(true);
  });
});
