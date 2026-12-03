import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { sembrarStages } from "../src/db/fixtures.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

const login = (f: { email: string; password: string }) =>
  request(app).post("/api/v1/auth/login").send({ email: f.email, password: f.password });

let organizacion: string;
let proyectoEntregado: string;
let proyectoActivo: string;
let tokenDev: string;
let tokenAjeno: string;
let proyectoSinOrg: string;
let organizacionSinFundacion: string;
let proyectoSinFundacion: string;

beforeAll(async () => {
  tokenDev = (await login(FIXTURES.activo)).body.token;
  tokenAjeno = (await login(FIXTURES.ajeno)).body.token;

  const ahora = new Date();
  organizacion = createId();
  await db
    .insertInto("Organization")
    .values({
      id: organizacion,
      name: "Grupo Perfil",
      slug: `grupo-perfil-${organizacion}`,
      bio: "Una bio cualquiera.",
      foundedYear: ahora.getUTCFullYear() - 12,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();

  const developer = await db
    .selectFrom("User")
    .select("id")
    .where("email", "=", FIXTURES.activo.email)
    .executeTakeFirstOrThrow();

  const crearProyecto = async (slug: string, ultimaEtapa: "Completed" | "InProgress") => {
    const id = createId();
    await db
      .insertInto("Project")
      .values({
        id,
        name: slug,
        slug,
        address: null,
        city: "Buenos Aires",
        country: "Argentina",
        latitude: null,
        longitude: null,
        totalUnits: 2,
        estimatedDelivery: null,
        status: "planning",
        organizationId: organizacion,
        createdAt: ahora,
        updatedAt: ahora
      })
      .execute();
    await db
      .insertInto("ProjectMember")
      .values({
        id: createId(),
        userId: developer.id,
        projectId: id,
        membershipRole: "developer",
        createdAt: ahora
      })
      .execute();
    await sembrarStages(db, id, [
      { name: "Fundaciones", sequenceOrder: 1, state: "Completed" },
      { name: "Estructura", sequenceOrder: 2, state: ultimaEtapa }
    ]);
    return id;
  };

  proyectoEntregado = await crearProyecto(`perfil-entregado-${organizacion}`, "Completed");
  proyectoActivo = await crearProyecto(`perfil-activo-${organizacion}`, "InProgress");

  const inversor = await db
    .selectFrom("User")
    .select("id")
    .where("email", "=", FIXTURES.investor.email)
    .executeTakeFirstOrThrow();

  const crearUnidad = async (
    projectId: string,
    ref: string,
    status: "sold" | "available",
    precio: number,
    metros: number
  ) => {
    await db
      .insertInto("Unit")
      .values({
        id: createId(),
        projectId,
        unitReference: ref,
        status,
        floor: 1,
        sizeM2: metros,
        priceMinorUnits: precio,
        currency: "USD",
        investorId: status === "sold" ? inversor.id : null,
        createdAt: ahora,
        updatedAt: ahora
      })
      .execute();
  };

  await crearUnidad(proyectoEntregado, "A-1", "sold", 30_000_000, 60);
  await crearUnidad(proyectoEntregado, "A-2", "sold", 45_000_000, 150);
  await crearUnidad(proyectoActivo, "B-1", "available", 31_000_000, 80);

  proyectoSinOrg = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;

  organizacionSinFundacion = createId();
  await db
    .insertInto("Organization")
    .values({
      id: organizacionSinFundacion,
      name: "Grupo Sin Fundación",
      slug: `grupo-sin-fundacion-${organizacionSinFundacion}`,
      bio: null,
      foundedYear: null,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();

  proyectoSinFundacion = createId();
  await db
    .insertInto("Project")
    .values({
      id: proyectoSinFundacion,
      name: "sin-fundacion",
      slug: `perfil-sin-fundacion-${organizacionSinFundacion}`,
      address: null,
      city: null,
      country: null,
      latitude: null,
      longitude: null,
      totalUnits: 1,
      estimatedDelivery: null,
      status: "planning",
      organizationId: organizacionSinFundacion,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  await db
    .insertInto("ProjectMember")
    .values({
      id: createId(),
      userId: developer.id,
      projectId: proyectoSinFundacion,
      membershipRole: "developer",
      createdAt: ahora
    })
    .execute();
});

afterAll(async () => {
  await db
    .deleteFrom("Stage")
    .where("projectId", "in", [proyectoEntregado, proyectoActivo])
    .execute();
  await db
    .deleteFrom("Unit")
    .where("projectId", "in", [proyectoEntregado, proyectoActivo])
    .execute();
  await db
    .deleteFrom("ProjectMember")
    .where("projectId", "in", [proyectoEntregado, proyectoActivo, proyectoSinFundacion])
    .execute();
  await db.deleteFrom("Project").where("organizationId", "=", organizacion).execute();
  await db.deleteFrom("Organization").where("id", "=", organizacion).execute();
  await db.deleteFrom("Project").where("organizationId", "=", organizacionSinFundacion).execute();
  await db.deleteFrom("Organization").where("id", "=", organizacionSinFundacion).execute();
});

describe("GET /projects/:id/developer", () => {
  it("devuelve la organización con sus estadísticas derivadas", async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${proyectoEntregado}/developer`)
      .set("Authorization", `Bearer ${tokenDev}`);

    expect(res.status).toBe(200);
    expect(res.body.organization.name).toBe("Grupo Perfil");
    expect(res.body.stats).toMatchObject({
      projectsDelivered: 1,
      unitsSold: 2,
      investors: 1,
      yearsInBusiness: 12
    });
  });

  it("parte las obras en previas y activas por su estado", async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${proyectoActivo}/developer`)
      .set("Authorization", `Bearer ${tokenDev}`);

    expect(res.status).toBe(200);
    expect(res.body.previousProjects).toHaveLength(1);
    expect(res.body.activeProjects).toHaveLength(1);
    expect(res.body.previousProjects[0].id).toBe(proyectoEntregado);
    expect(res.body.activeProjects[0].id).toBe(proyectoActivo);
  });

  it("agrega el precio desde y el rango de metros de cada obra", async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${proyectoEntregado}/developer`)
      .set("Authorization", `Bearer ${tokenDev}`);

    const entregado = res.body.previousProjects[0];
    expect(entregado.priceFromMinorUnits).toBe(30_000_000);
    expect(entregado.priceCurrency).toBe("USD");
    expect(entregado.sizeMinM2).toBe(60);
    expect(entregado.sizeMaxM2).toBe(150);
  });

  it("**no** devuelve rating ni conteo de inversores como reputación (D-094)", async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${proyectoEntregado}/developer`)
      .set("Authorization", `Bearer ${tokenDev}`);

    expect(res.body.organization).not.toHaveProperty("rating");
    expect(res.body.stats).not.toHaveProperty("rating");
  });

  it("yearsInBusiness es null, no 0, cuando la organización no declaró foundedYear", async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${proyectoSinFundacion}/developer`)
      .set("Authorization", `Bearer ${tokenDev}`);

    expect(res.status).toBe(200);
    expect(res.body.stats.yearsInBusiness).toBeNull();
  });

  it("404 si el proyecto no tiene organización", async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${proyectoSinOrg}/developer`)
      .set("Authorization", `Bearer ${tokenDev}`);

    expect(res.status).toBe(404);
  });

  it("403 si quien pide no es miembro del proyecto", async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${proyectoEntregado}/developer`)
      .set("Authorization", `Bearer ${tokenAjeno}`);

    expect(res.status).toBe(403);
  });

  it("401 sin sesión", async () => {
    const res = await request(app).get(`/api/v1/projects/${proyectoEntregado}/developer`);
    expect(res.status).toBe(401);
  });
});
