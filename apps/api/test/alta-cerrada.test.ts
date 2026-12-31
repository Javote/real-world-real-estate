import request from "supertest";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

// D-113: hasta G5 no se crea ningún proyecto en mainnet. Lo cierra `ALTA_DE_PROYECTOS`.

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await db.destroy();
});

describe("con ALTA_DE_PROYECTOS en false no entra ningún proyecto", () => {
  it.each([
    ["/api/v1/developer/projects", FIXTURES.activo],
    ["/api/v1/developer/projects", FIXTURES.admin],
    ["/api/v1/projects", FIXTURES.admin]
  ])(
    "POST %s: 403 PROJECT_CREATION_CLOSED, sin escribir nada; abierta, entra",
    async (ruta, quien) => {
      const { token } = (
        await request(app)
          .post("/api/v1/auth/login")
          .send({ email: quien.email, password: quien.password })
      ).body;
      const slug = `alta-cerrada-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      const crear = () =>
        request(app)
          .post(ruta)
          .set("Authorization", `Bearer ${token}`)
          .send({ name: "Alta cerrada", slug, latitude: -34.6, longitude: -58.4, totalUnits: 1 });
      const creados = () =>
        db.selectFrom("Project").select("id").where("slug", "=", slug).execute();

      vi.stubEnv("ALTA_DE_PROYECTOS", "false");
      const cerrada = await crear();
      expect({ status: cerrada.status, code: cerrada.body.code }).toEqual({
        status: 403,
        code: "PROJECT_CREATION_CLOSED"
      });
      expect(await creados()).toEqual([]);

      vi.stubEnv("ALTA_DE_PROYECTOS", "true");
      expect((await crear()).status).toBe(201);
      expect(await creados()).toHaveLength(1);
    }
  );
});
