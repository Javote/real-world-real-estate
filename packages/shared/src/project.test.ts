import { describe, expect, it } from "vitest";
import {
  estadoDelProyecto,
  PROJECT_STATUSES,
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

  it("projectListItemSchema extiende con las etapas", () => {
    expect(projectListItemSchema.safeParse({ ...proyecto, stages: [stage] }).success).toBe(true);
  });
});
