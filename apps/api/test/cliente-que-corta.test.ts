import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import * as dominio from "../src/domain/stage-transition.js";
import { db } from "../src/lib/db.js";
import { storage } from "../src/lib/storage.js";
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

/** Manda el pedido, y corta la conexión cuando el servidor llegó hasta donde el test lo espera. */
async function cortarCuando(
  llego: Promise<void>,
  opciones: { method: string; path: string; tipo?: string },
  cuerpo?: Buffer
) {
  const corto = new Promise<void>((listo) => {
    servidor.once("request", (_req, res) => res.once("close", listo));
  });
  const pedido = http.request({
    port: (servidor.address() as AddressInfo).port,
    method: opciones.method,
    path: opciones.path,
    headers: {
      authorization: `Bearer ${token}`,
      ...(opciones.tipo && { "content-type": opciones.tipo })
    }
  });
  pedido.on("error", () => {});
  pedido.end(cuerpo);
  await llego;
  pedido.destroy();
  await corto;
}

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

    await cortarCuando(llego, {
      method: "POST",
      path: `/api/v1/projects/${proyecto}/stages/${etapa.id}/retry-anchor`
    });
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

  it("la portada queda con su archivo y su audit", async () => {
    const guardar = storage.put.bind(storage);
    let seguir!: () => void;
    const llego = new Promise<void>((avisar) => {
      vi.spyOn(storage, "put").mockImplementationOnce(async (entrada) => {
        const esperar = new Promise<void>((r) => {
          seguir = r;
        });
        avisar();
        await esperar;
        return guardar(entrada);
      });
    });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const cabecera =
      '--limite\r\ncontent-disposition: form-data; name="file"; filename="a.png"\r\ncontent-type: image/png\r\n\r\n';

    await cortarCuando(
      llego,
      {
        method: "PUT",
        path: `/api/v1/developer/projects/${proyecto}/cover`,
        tipo: "multipart/form-data; boundary=limite"
      },
      Buffer.concat([Buffer.from(cabecera), png, Buffer.from("\r\n--limite--\r\n")])
    );
    seguir();

    const portada = await vi.waitFor(() =>
      db
        .selectFrom("ProjectCover")
        .select("storageRef")
        .where("projectId", "=", proyecto)
        .executeTakeFirstOrThrow()
    );
    await vi.waitFor(async () => {
      const audit = await db
        .selectFrom("AuditLog")
        .select("id")
        .where("entityId", "=", proyecto)
        .where("action", "=", "UPDATE_PROJECT_COVER")
        .execute();
      expect(audit.length).toBeGreaterThan(0);
    });
    expect(await storage.exists(portada.storageRef)).toBe(true);
  });
});
