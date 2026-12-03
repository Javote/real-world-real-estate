import { estadoDelProyecto, STAGE_STATES, type StageState } from "@plataforma/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { sembrarStages } from "../src/db/fixtures.js";
import { createId } from "../src/db/id.js";
import type { ProjectStatus } from "../src/db/types.js";
import { db } from "../src/lib/db.js";
import { estadoDelProyectoSql } from "../src/platform/estado-del-proyecto.js";
import { FIXTURES } from "./global-setup.js";

const creados: string[] = [];

async function proyectoCon(etapas: readonly StageState[], guardado: ProjectStatus = "planning") {
  const id = createId();
  const ahora = new Date();
  await db
    .insertInto("Project")
    .values({
      id,
      name: `estado ${etapas.join("+") || "sin etapas"}`,
      slug: `estado-${id}`,
      address: null,
      city: null,
      country: null,
      latitude: null,
      longitude: null,
      totalUnits: 0,
      estimatedDelivery: null,
      status: guardado,
      organizationId: null,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  await sembrarStages(
    db,
    id,
    etapas.map((state, i) => ({ name: `Etapa ${i + 1}`, sequenceOrder: i + 1, state }))
  );
  creados.push(id);
  return id;
}

let tokenAdmin: string;

beforeAll(async () => {
  tokenAdmin = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.admin.email, password: FIXTURES.admin.password })
  ).body.token;
});

afterAll(async () => {
  await db.deleteFrom("AuditLog").where("entityId", "in", creados).execute();
  await db.deleteFrom("Stage").where("projectId", "in", creados).execute();
  await db.deleteFrom("Project").where("id", "in", creados).execute();
});

describe("el estado del proyecto sale de sus etapas", () => {
  it("el SQL da lo mismo que estadoDelProyecto, con hasta dos etapas", async () => {
    const combinaciones: StageState[][] = [
      [],
      ...STAGE_STATES.map((a) => [a]),
      ...STAGE_STATES.flatMap((a) => STAGE_STATES.map((b) => [a, b]))
    ];
    const ids = await Promise.all(combinaciones.map((etapas) => proyectoCon(etapas)));

    const filas = await db
      .selectFrom("Project")
      .select(["id", estadoDelProyectoSql().as("status")])
      .where("id", "in", ids)
      .execute();
    const porId = new Map(filas.map((f) => [f.id, f.status]));

    combinaciones.forEach((etapas, i) => {
      expect([etapas, porId.get(ids[i]!)]).toEqual([etapas, estadoDelProyecto(etapas)]);
    });
  });

  it("las lecturas no miran la columna guardada", async () => {
    const id = await proyectoCon(["Completed", "InProgress"], "completed");
    const stage = await db
      .selectFrom("Stage")
      .select("id")
      .where("projectId", "=", id)
      .where("sequenceOrder", "=", 1)
      .executeTakeFirstOrThrow();
    const leer = (path: string) =>
      request(app).get(`/api/v1${path}`).set("Authorization", `Bearer ${tokenAdmin}`);

    expect((await leer(`/projects/${id}`)).body.status).toBe("in_progress");
    expect((await leer(`/developer/projects/${id}`)).body.status).toBe("in_progress");
    expect((await leer(`/stages/${stage.id}`)).body.project.status).toBe("in_progress");

    const enObra = (await leer("/projects?status=in_progress")).body as { id: string }[];
    const entregados = (await leer("/projects?status=completed")).body as { id: string }[];
    expect(enObra.map((p) => p.id)).toContain(id);
    expect(entregados.map((p) => p.id)).not.toContain(id);

    const delDeveloper = (await leer("/developer/projects")).body as {
      id: string;
      status: string;
    }[];
    expect(delDeveloper.find((p) => p.id === id)?.status).toBe("in_progress");
  });

  it("el admin ya no lo escribe: un status en el PATCH se descarta", async () => {
    const id = await proyectoCon(["Pending"]);

    const res = await request(app)
      .patch(`/api/v1/projects/${id}`)
      .set("Authorization", `Bearer ${tokenAdmin}`)
      .send({ status: "completed" });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("planning");
    const guardado = await db
      .selectFrom("Project")
      .select("status")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    expect(guardado.status).toBe("planning");
  });
});
