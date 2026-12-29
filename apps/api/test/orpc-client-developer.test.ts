import type http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { db } from "../src/lib/db.js";
import { capitalOrpcRouter } from "../src/routes/capital.routes.js";
import { developerComercialOrpcRouter } from "../src/routes/developer-comercial.routes.js";
import { FIXTURES } from "./global-setup.js";
import { escuchar } from "./helpers/escuchar.js";
import { createORPCClient, OpenAPILink, type RouterClient } from "./helpers/orpc.js";

let servidor: http.Server;
let baseUrl: string;
let tokenDev: string;

beforeAll(async () => {
  servidor = await escuchar(app);
  const { port } = servidor.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}/api/v1/developer`;

  const login = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password });
  tokenDev = login.body.token;
});

afterAll(async () => {
  servidor.close();
  await db.destroy();
});

describe("cliente oRPC tipado de developer, contra el servidor real (SPEC-212 §D)", () => {
  it("unitsProcedure (developer-comercial.routes.ts): el mismo prefijo, otro router oRPC", async () => {
    const link = new OpenAPILink(developerComercialOrpcRouter, {
      url: baseUrl,
      headers: () => ({ Authorization: `Bearer ${tokenDev}` })
    });
    const client = createORPCClient<RouterClient<typeof developerComercialOrpcRouter>>(link);

    const unidades = await client.unitsProcedure();

    expect(Array.isArray(unidades)).toBe(true);
  });

  it("createInvitationProcedure: `UNIT_NOT_AVAILABLE` llega con nombre, no anidado en `data.code`", async () => {
    const link = new OpenAPILink(developerComercialOrpcRouter, {
      url: baseUrl,
      headers: () => ({ Authorization: `Bearer ${tokenDev}` })
    });
    const client = createORPCClient<RouterClient<typeof developerComercialOrpcRouter>>(link);

    const proyecto = await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow();
    const unidadVendida = await db
      .selectFrom("Unit")
      .select("id")
      .where("projectId", "=", proyecto.id)
      .where("status", "=", "sold")
      .executeTakeFirst();

    if (!unidadVendida) return;

    await expect(
      client.createInvitationProcedure({
        id: proyecto.id,
        unitId: unidadVendida.id,
        investorEmail: "otro@spec212.local",
        amountMinorUnits: 1,
        currency: "USD"
      })
    ).rejects.toMatchObject({ code: "UNIT_NOT_AVAILABLE", status: 409 });
  });

  it("summaryProcedure (capital.routes.ts): el mismo prefijo, un tercer router oRPC", async () => {
    const link = new OpenAPILink(capitalOrpcRouter, {
      url: baseUrl,
      headers: () => ({ Authorization: `Bearer ${tokenDev}` })
    });
    const client = createORPCClient<RouterClient<typeof capitalOrpcRouter>>(link);

    const resumen = await client.summaryProcedure();

    expect(typeof resumen.raisedMinorUnits).toBe("number");
    expect(typeof resumen.releasedMinorUnits).toBe("number");
  });
});
