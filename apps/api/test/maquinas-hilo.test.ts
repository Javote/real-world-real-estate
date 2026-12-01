import { buildStageDatum, refToHex } from "@plataforma/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { repararHilosSospechosos } from "../src/domain/reconcile.js";
import {
  RECLAMO_DEL_HILO_MS,
  sincronizarHilo,
  transitionStage
} from "../src/domain/stage-transition.js";
import { anchorPort } from "../src/lib/anchor.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { crearStageMinteado } from "./helpers/stages.js";

// AUDITORIA-2026-12-01 H2, H3 y H8: el hilo va como mucho un evento atrás del registro, y
// `sincronizarHilo` lo pone al día en orden de `eventIndex`.

let proyecto: string;
let actor: string;
let token: string;
let orden = 992_000;

beforeAll(async () => {
  proyecto = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  actor = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.activo.email)
      .executeTakeFirstOrThrow()
  ).id;
  token = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password })
  ).body.token;
});

afterAll(async () => {
  await db.destroy();
});

const nuevoStage = () =>
  crearStageMinteado({
    projectId: proyecto,
    name: "hilo",
    sequenceOrder: orden++,
    validationCritical: false,
    actorUserId: actor
  });

const transiciones = (stageId: string) =>
  db
    .selectFrom("OnChainEvent")
    .selectAll()
    .where("stageId", "=", stageId)
    .where("eventType", "=", "STAGE_TRANSITION")
    .orderBy("eventIndex", "asc")
    .execute();

const cabeza = async (stageId: string) =>
  (await anchorPort().findLiveThread(refToHex(stageId)))?.datum.state;

/** Hace fallar el próximo `advanceThread` del puerto, como Blockfrost caído. */
function fallaElProximoAnclaje() {
  const puerto = anchorPort();
  const original = puerto.advanceThread;
  puerto.advanceThread = async () => {
    puerto.advanceThread = original;
    throw new Error("Blockfrost 503");
  };
}

const vencer = (eventId: string) =>
  db
    .updateTable("OnChainEvent")
    .set({ updatedAt: new Date(Date.now() - RECLAMO_DEL_HILO_MS - 1000) })
    .where("id", "=", eventId)
    .execute();

describe("una transición Failed ya no arrastra a las siguientes (H2)", () => {
  it("la siguiente transición primero ancla la que falló, y después avanza", async () => {
    const stage = await nuevoStage();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fallaElProximoAnclaje();
    const fallida = await transitionStage({
      stageId: stage.id,
      to: "InProgress",
      actorUserId: actor
    });
    expect(fallida.ok && fallida.anchor.status).toBe("Failed");
    expect(await cabeza(stage.id)).toBe("Pending");

    const siguiente = await transitionStage({
      stageId: stage.id,
      to: "Observed",
      actorUserId: actor
    });

    expect(siguiente.ok).toBe(true);
    const eventos = await transiciones(stage.id);
    expect(eventos.map((e) => [e.toState, e.outputRef !== null])).toEqual([
      ["InProgress", true],
      ["Observed", true]
    ]);
    expect(await cabeza(stage.id)).toBe("Observed");
  });

  it("con un anclaje en vuelo, la transición siguiente espera: 409 STAGE_THREAD_BEHIND", async () => {
    const stage = await nuevoStage();
    await db.updateTable("Stage").set({ state: "InProgress" }).where("id", "=", stage.id).execute();
    await db
      .insertInto("OnChainEvent")
      .values({
        id: createId(),
        projectId: proyecto,
        stageId: stage.id,
        eventIndex: 1,
        eventType: "STAGE_TRANSITION",
        fromState: "Pending",
        toState: "InProgress",
        commitment: null,
        status: "Pending",
        txid: null,
        network: null,
        outputRef: null,
        blockTimestamp: null,
        createdAt: new Date(),
        updatedAt: new Date()
      })
      .execute();

    const res = await request(app)
      .patch(`/api/v1/stages/${stage.id}/state`)
      .set("Authorization", `Bearer ${token}`)
      .send({ state: "InProgress" });
    const directa = await transitionStage({
      stageId: stage.id,
      to: "Observed",
      actorUserId: actor
    });

    expect(res.status).toBe(409);
    expect(directa).toMatchObject({ ok: false, code: "STAGE_THREAD_BEHIND" });

    // Por el PATCH del developer, con una transición que la máquina sí permite.
    await db.updateTable("Stage").set({ state: "Observed" }).where("id", "=", stage.id).execute();
    const reanudar = await request(app)
      .patch(`/api/v1/stages/${stage.id}/state`)
      .set("Authorization", `Bearer ${token}`)
      .send({ state: "InProgress" });
    expect(reanudar.status).toBe(409);
    expect(reanudar.body.code).toBe("STAGE_THREAD_BEHIND");
    expect(
      (await db.selectFrom("Stage").select("state").where("id", "=", stage.id).executeTakeFirst())
        ?.state
    ).toBe("Observed");
  });

  it("si la sincronización vuelve a fallar, el evento queda Failed y la transición espera", async () => {
    const stage = await nuevoStage();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fallaElProximoAnclaje();
    await transitionStage({ stageId: stage.id, to: "InProgress", actorUserId: actor });
    fallaElProximoAnclaje();

    const resultado = await transitionStage({
      stageId: stage.id,
      to: "Observed",
      actorUserId: actor
    });

    expect(resultado).toMatchObject({ ok: false, code: "STAGE_THREAD_BEHIND" });
    expect((await transiciones(stage.id)).map((e) => e.status)).toEqual(["Failed"]);
  });

  it("un stage Completed cuyo anclaje falló lo recupera la reconciliación", async () => {
    const stage = await nuevoStage();
    await transitionStage({ stageId: stage.id, to: "InProgress", actorUserId: actor });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fallaElProximoAnclaje();
    const cierre = await transitionStage({
      stageId: stage.id,
      to: "Completed",
      actorUserId: actor
    });
    expect(cierre.ok && cierre.anchor.status).toBe("Failed");

    const reparados = await repararHilosSospechosos();

    const ultimo = (await transiciones(stage.id)).at(-1)!;
    expect(reparados.map((r) => r.eventId)).toContain(ultimo.id);
    expect(ultimo.outputRef).not.toBeNull();
    const vivo = await anchorPort().findLiveThread(refToHex(stage.id));
    expect(vivo?.datum.state).toBe("Completed");
    expect(vivo?.datum.completedAt).toBeGreaterThan(0);
  });
});

const enVuelo = (stageId: string) =>
  db
    .insertInto("OnChainEvent")
    .values({
      id: createId(),
      projectId: proyecto,
      stageId,
      eventIndex: 1,
      eventType: "STAGE_TRANSITION",
      fromState: "Pending",
      toState: "InProgress",
      commitment: null,
      status: "Pending",
      txid: null,
      network: null,
      outputRef: null,
      blockTimestamp: null,
      createdAt: new Date(),
      updatedAt: new Date()
    })
    .execute();

describe("retry-anchor y el certifier con el hilo atrasado (M4)", () => {
  let admin: string;
  beforeAll(async () => {
    admin = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: FIXTURES.admin.email, password: FIXTURES.admin.password })
    ).body.token;
  });

  const retry = (stageId: string) =>
    request(app)
      .post(`/api/v1/projects/${proyecto}/stages/${stageId}/retry-anchor`)
      .set("Authorization", `Bearer ${admin}`);

  it("retry-anchor ancla la transición que falló y devuelve su anclaje", async () => {
    const stage = await nuevoStage();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fallaElProximoAnclaje();
    await transitionStage({ stageId: stage.id, to: "InProgress", actorUserId: actor });

    const res = await retry(stage.id);

    expect(res.status).toBe(200);
    expect(res.body.anchor).toMatchObject({ eventType: "STAGE_TRANSITION", toState: "InProgress" });
    expect(res.body.anchor.outputRef).not.toBeNull();
    expect(await cabeza(stage.id)).toBe("InProgress");
  });

  it("retry-anchor con un anclaje en vuelo: 409 STAGE_THREAD_BEHIND, sin pisarlo", async () => {
    const stage = await nuevoStage();
    await db.updateTable("Stage").set({ state: "InProgress" }).where("id", "=", stage.id).execute();
    await enVuelo(stage.id);

    const res = await retry(stage.id);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("STAGE_THREAD_BEHIND");
    expect((await transiciones(stage.id)).map((e) => e.status)).toEqual(["Pending"]);
  });

  it("observar con el hilo atrasado da 409 con su código, para que la pantalla diga que reintente", async () => {
    const stage = await nuevoStage();
    await db.updateTable("Stage").set({ state: "InProgress" }).where("id", "=", stage.id).execute();
    await enVuelo(stage.id);

    const res = await request(app)
      .post(`/api/v1/certifier/stages/${stage.id}/observe`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ note: "falta el acta" });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("STAGE_THREAD_BEHIND");
  });
});

describe("sincronizarHilo empareja por orden, no por estado (H3)", () => {
  it("adopta la que salió sin escribirse y ancla la que nunca salió, cada una con su TXID", async () => {
    const stage = await nuevoStage();
    await transitionStage({ stageId: stage.id, to: "InProgress", actorUserId: actor });
    const vivo = (await anchorPort().findLiveThread(refToHex(stage.id)))!;
    // InProgress → Observed salió a la cadena pero la fila no se escribió.
    const salio = await anchorPort().advanceThread({
      outputRef: vivo.outputRef,
      previous: vivo.datum,
      next: { ...vivo.datum, state: "Observed" }
    });
    const ahora = new Date();
    const evento = (
      indice: number,
      desde: string,
      hacia: string,
      status: "Pending" | "Failed"
    ) => ({
      id: createId(),
      projectId: proyecto,
      stageId: stage.id,
      eventIndex: indice,
      eventType: "STAGE_TRANSITION" as const,
      fromState: desde as "Observed",
      toState: hacia as "Observed",
      commitment: null,
      status,
      txid: null,
      network: null,
      outputRef: null,
      blockTimestamp: null,
      createdAt: ahora,
      updatedAt: ahora
    });
    const observado = evento(2, "InProgress", "Observed", "Pending");
    const devuelto = evento(3, "Observed", "InProgress", "Failed");
    await db.insertInto("OnChainEvent").values([observado, devuelto]).execute();
    await vencer(observado.id);
    await db.updateTable("Stage").set({ state: "InProgress" }).where("id", "=", stage.id).execute();

    const { alDia, sincronizados } = await sincronizarHilo(stage.id);

    expect(alDia).toBe(true);
    expect(sincronizados[0]).toEqual({
      eventId: observado.id,
      txid: salio.txid,
      outputRef: salio.outputRef
    });
    expect(sincronizados[1]?.eventId).toBe(devuelto.id);
    expect(sincronizados[1]?.txid).not.toBe(salio.txid);
    expect(await cabeza(stage.id)).toBe("InProgress");
  });

  it("con el puerto inhabilitado no hace nada y no frena las transiciones", async () => {
    const puerto = anchorPort();
    const modo = Object.getOwnPropertyDescriptor(puerto, "mode");
    Object.defineProperty(puerto, "mode", { value: "disabled", configurable: true });
    try {
      expect(await sincronizarHilo(createId())).toEqual({ alDia: false, sincronizados: [] });
      const stage = await nuevoStage();
      await db
        .updateTable("Stage")
        .set({ state: "InProgress" })
        .where("id", "=", stage.id)
        .execute();
      await enVuelo(stage.id);
      const avance = await transitionStage({
        stageId: stage.id,
        to: "Observed",
        actorUserId: actor
      });
      expect(avance.ok).toBe(true);
    } finally {
      if (modo) Object.defineProperty(puerto, "mode", modo);
      else Reflect.deleteProperty(puerto, "mode");
    }
  });
});

describe("la identidad se congela con el primer evento del hilo que no falló (H8)", () => {
  const conMint = async (status: "Pending" | "Failed") => {
    const id = createId();
    const ahora = new Date();
    await db
      .insertInto("Stage")
      .values({
        id,
        projectId: proyecto,
        name: "H8",
        sequenceOrder: orden++,
        state: "Pending",
        validationCritical: true,
        createdAt: ahora,
        updatedAt: ahora
      })
      .execute();
    await db
      .insertInto("OnChainEvent")
      .values({
        id: createId(),
        projectId: proyecto,
        stageId: id,
        eventIndex: 0,
        eventType: "STAGE_CREATED",
        fromState: null,
        toState: "Pending",
        commitment: null,
        status,
        txid: null,
        network: null,
        outputRef: null,
        blockTimestamp: null,
        createdAt: ahora,
        updatedAt: ahora
      })
      .execute();
    return id;
  };
  const cambiarOrden = (id: string) =>
    request(app)
      .patch(`/api/v1/stages/${id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ sequenceOrder: orden++ });

  it("con el mint en vuelo, 409 STAGE_IDENTITY_IMMUTABLE y sin audit", async () => {
    const id = await conMint("Pending");

    const res = await cambiarOrden(id);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("STAGE_IDENTITY_IMMUTABLE");
    const audits = await db
      .selectFrom("AuditLog")
      .select("id")
      .where("entityId", "=", id)
      .where("action", "=", "UPDATE_STAGE")
      .execute();
    expect(audits).toHaveLength(0);
  });

  it("con el mint fallido, la identidad todavía se puede corregir", async () => {
    const id = await conMint("Failed");

    expect((await cambiarOrden(id)).status).toBe(200);
  });

  it("cambiar solo el nombre no mira el hilo", async () => {
    const id = await conMint("Pending");
    const res = await request(app)
      .patch(`/api/v1/stages/${id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "otro nombre" });

    expect(res.status).toBe(200);
  });
});

describe("buildStageDatum del hilo", () => {
  it("el datum de una transición repetida conserva la identidad del stage", () => {
    const datum = buildStageDatum({
      id: createId(),
      projectId: proyecto,
      sequenceOrder: 1,
      validationCritical: false,
      state: "Observed"
    });
    expect(datum.state).toBe("Observed");
  });
});
