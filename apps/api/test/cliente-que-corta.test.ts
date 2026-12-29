import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import * as dominio from "../src/domain/stage-transition.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { escuchar } from "./helpers/escuchar.js";
import { crearStageMinteado, siguienteOrden } from "./helpers/stages.js";

// Una escritura que arrancó termina, aunque quien la pidió ya no espere: si no, una transacción queda
// en la cadena y no en el registro de auditoría.

let servidor: http.Server;
let token: string;
let proyecto: string;
let etapa: Awaited<ReturnType<typeof crearStageMinteado>>;

beforeAll(async () => {
  servidor = await escuchar(app);
  token = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.admin.email, password: FIXTURES.admin.password })
  ).body.token;
  proyecto = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  const admin = await db
    .selectFrom("User")
    .select("id")
    .where("email", "=", FIXTURES.admin.email)
    .executeTakeFirstOrThrow();
  etapa = await crearStageMinteado({
    projectId: proyecto,
    name: "Etapa del que corta",
    sequenceOrder: siguienteOrden(),
    actorUserId: admin.id
  });
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  servidor.close();
  await db.destroy();
});

describe("un cliente que corta la conexión en el medio de una escritura", () => {
  it("reintentar un anclaje queda en el audit igual", async () => {
    const ancla = await db
      .selectFrom("OnChainEvent")
      .selectAll()
      .where("stageId", "=", etapa.id)
      .executeTakeFirstOrThrow();
    const fila = await db
      .selectFrom("Stage")
      .selectAll()
      .where("id", "=", etapa.id)
      .executeTakeFirstOrThrow();

    let anclar!: () => void;
    const llego = new Promise<void>((avisar) => {
      vi.spyOn(dominio, "retryStageMint").mockImplementationOnce(
        () =>
          new Promise((resolver) => {
            anclar = () => resolver({ ok: true, stage: fila, anchor: ancla });
            avisar();
          })
      );
    });

    const corto = new Promise<void>((listo) => {
      servidor.once("request", (_req, res) => res.once("close", listo));
    });
    const pedido = http.request({
      port: (servidor.address() as AddressInfo).port,
      method: "POST",
      path: `/api/v1/projects/${proyecto}/stages/${etapa.id}/retry-anchor`,
      headers: { authorization: `Bearer ${token}` }
    });
    pedido.on("error", () => {});
    pedido.end();
    await llego;
    pedido.destroy();
    await corto;
    anclar();

    await vi.waitFor(async () => {
      const audit = await db
        .selectFrom("AuditLog")
        .select("action")
        .where("entityId", "=", etapa.id)
        .where("action", "=", "RETRY_STAGE_ANCHOR")
        .execute();
      expect(audit).toHaveLength(1);
    });
  });
});
