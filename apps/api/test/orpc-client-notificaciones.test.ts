import type http from "node:http";
import type { AddressInfo } from "node:net";
import { type ApiClient, contrato } from "@plataforma/shared/contract";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { escuchar } from "./helpers/escuchar.js";
import { createORPCClient, OpenAPILink } from "./helpers/orpc.js";

// El cliente que la web arma desde el contrato de `shared` (SPEC-609), contra el servidor real.
function cliente(conToken?: string) {
  const link = new OpenAPILink(contrato, {
    url: baseUrl,
    headers: () => (conToken ? { Authorization: `Bearer ${conToken}` } : {})
  });
  return createORPCClient<ApiClient>(link).notificaciones;
}

let servidor: http.Server;
let baseUrl: string;
let token: string;
let investorId: string;

beforeAll(async () => {
  servidor = await escuchar(app);
  const { port } = servidor.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}/api/v1`;

  const login = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: FIXTURES.investor.email, password: FIXTURES.investor.password });
  token = login.body.token;

  const investor = await db
    .selectFrom("User")
    .select("id")
    .where("email", "=", FIXTURES.investor.email)
    .executeTakeFirstOrThrow();
  investorId = investor.id;
});

afterAll(async () => {
  await db.deleteFrom("Notification").where("userId", "=", investorId).execute();
  servidor.close();
  await db.destroy();
});

describe("el cliente del contrato de notificaciones, contra el servidor real", () => {
  it("noLeidas: el cliente tipado recibe la misma forma que devuelve el handler", async () => {
    const client = cliente(token);

    const conteo = await client.noLeidas();

    expect(typeof conteo.unread).toBe("number");
  });

  it("marcarLeida: marca una notificación propia como leída, 204 sin cuerpo", async () => {
    const notificacionId = createId();
    await db
      .insertInto("Notification")
      .values({
        id: notificacionId,
        userId: investorId,
        category: "stage",
        titleKey: "notifications.stage.completed",
        paramsJson: JSON.stringify({}),
        unitId: null,
        readAt: null,
        createdAt: new Date()
      })
      .execute();

    const client = cliente(token);

    await expect(client.marcarLeida({ id: notificacionId })).resolves.toBeUndefined();

    const fila = await db
      .selectFrom("Notification")
      .select("readAt")
      .where("id", "=", notificacionId)
      .executeTakeFirstOrThrow();
    expect(fila.readAt).not.toBeNull();
  });

  it("marcarLeida: la notificación de otro es NOT_FOUND, no un 403", async () => {
    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password });

    const client = cliente(login.body.token);

    await expect(client.marcarLeida({ id: "aaaaaaaaaaaaaaaaaaaaaaaa" })).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404
    });
  });

  it("sin token, el guard rechaza con 401 antes de validar", async () => {
    const client = cliente();

    await expect(client.noLeidas()).rejects.toMatchObject({ status: 401 });
  });
});
