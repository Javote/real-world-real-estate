import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import {
  anchorCommitmentEvent,
  anclarEvidenciaUnaVez,
  reanclarVencidos
} from "../src/domain/anchoring.js";
import {
  anchorEvent,
  recordOnChainEvent,
  retryStageMint,
  sincronizarHilo,
  transitionStage
} from "../src/domain/stage-transition.js";
import { anchorPort } from "../src/lib/anchor.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { crearStageMinteado, siguienteOrden } from "./helpers/stages.js";

// SPEC-804 EFF-COLA: un anclaje que espera su turno en la cola no está abandonado, tarde lo que tarde.

let proyecto: string;
let actor: string;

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
});
afterAll(async () => {
  await db.destroy();
});

/** Deja el próximo envío esperando su turno, hasta `soltar`. Cuenta todos los envíos. */
function enLaCola(metodo: "openThread" | "advanceThread" | "anchorCommitment") {
  const puerto = anchorPort() as unknown as Record<
    typeof metodo,
    (input: { reference?: string }) => Promise<unknown>
  >;
  const original = puerto[metodo].bind(puerto);
  let soltar!: () => void;
  let avisar!: () => void;
  const turno = new Promise<void>((ok) => {
    soltar = ok;
  });
  const llego = new Promise<void>((ok) => {
    avisar = ok;
  });
  const espia = vi.spyOn(puerto, metodo).mockImplementation(async (input) => {
    if (espia.mock.calls.length === 1) {
      avisar();
      await turno;
    }
    return original(input);
  });
  return { espia, llego, soltar };
}

const HACE_UNA_HORA = () => new Date(Date.now() - 60 * 60_000);
const envejecer = (id: string) =>
  db
    .updateTable("OnChainEvent")
    .set({ updatedAt: HACE_UNA_HORA(), createdAt: HACE_UNA_HORA() })
    .where("id", "=", id)
    .execute();
const leer = (id: string) =>
  db.selectFrom("OnChainEvent").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

describe("un anclaje que espera en la cola", () => {
  it("un avance de etapa no se reenvía aunque venza su reclamo, y no termina Failed", async () => {
    const stage = await crearStageMinteado({
      projectId: proyecto,
      name: "en vuelo",
      sequenceOrder: siguienteOrden(),
      validationCritical: false,
      actorUserId: actor
    });
    const { espia, llego, soltar } = enLaCola("advanceThread");
    try {
      const primero = transitionStage({ stageId: stage.id, to: "InProgress", actorUserId: actor });
      await llego;
      const { id } = await db
        .selectFrom("OnChainEvent")
        .select("id")
        .where("stageId", "=", stage.id)
        .where("eventType", "=", "STAGE_TRANSITION")
        .executeTakeFirstOrThrow();
      await envejecer(id);

      expect(await sincronizarHilo(stage.id)).toEqual({ alDia: false, sincronizados: [] });
      soltar();
      await primero;

      expect(espia).toHaveBeenCalledTimes(1);
      expect(await leer(id)).toMatchObject({ status: "Confirmed", txid: expect.any(String) });
    } finally {
      soltar();
      espia.mockRestore();
    }
  });

  it("retry-anchor no acuña un segundo hilo mientras el primero espera su turno", async () => {
    const ahora = new Date();
    const stage = await db
      .insertInto("Stage")
      .values({
        id: createId(),
        projectId: proyecto,
        name: "en vuelo",
        sequenceOrder: siguienteOrden(),
        state: "Pending",
        validationCritical: false,
        createdAt: ahora,
        updatedAt: ahora
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const evento = await recordOnChainEvent({
      projectId: proyecto,
      stageId: stage.id,
      eventType: "STAGE_CREATED",
      fromState: null,
      toState: "Pending"
    });
    const { espia, llego, soltar } = enLaCola("openThread");
    try {
      const primero = anchorEvent(evento, stage, null);
      await llego;
      expect(await retryStageMint(stage.id)).toEqual({
        ok: false,
        status: 409,
        code: "STAGE_THREAD_BEHIND"
      });
      soltar();
      expect((await primero).txid).not.toBeNull();
      expect(espia).toHaveBeenCalledTimes(1);
    } finally {
      soltar();
      espia.mockRestore();
    }
  });

  it("un commitment no lo reenvía el barrido", async () => {
    const { espia, llego, soltar } = enLaCola("anchorCommitment");
    try {
      const reference = createId();
      const primero = anchorCommitmentEvent({
        projectId: proyecto,
        eventType: "PAYMENT_RELEASE",
        commitment: "b".repeat(64),
        reference
      });
      await llego;
      const { id } = await db
        .selectFrom("OnChainEvent")
        .select("id")
        .where("referenceId", "=", reference)
        .executeTakeFirstOrThrow();
      await envejecer(id);

      expect((await reanclarVencidos()).map((r) => r.eventId)).not.toContain(id);
      soltar();
      await primero;
      expect(espia.mock.calls.filter(([input]) => input.reference === reference)).toHaveLength(1);
    } finally {
      soltar();
      espia.mockRestore();
    }
  });

  it("una evidencia no se declara de nuevo: devuelve el anclaje que espera", async () => {
    const ahora = new Date();
    const evidenceId = createId();
    const stage = await crearStageMinteado({
      projectId: proyecto,
      name: "en vuelo",
      sequenceOrder: siguienteOrden(),
      actorUserId: actor
    });
    await db
      .insertInto("Evidence")
      .values({
        id: evidenceId,
        projectId: proyecto,
        stageId: stage.id,
        uploadedById: actor,
        evidenceType: "certificate",
        category: "permits",
        authoritative: true,
        issuingAuthority: "Municipalidad de Córdoba",
        originalFilename: "en-vuelo.pdf",
        storedFilename: `${evidenceId}.pdf`,
        storagePath: `/tmp/no-existe/${evidenceId}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 1,
        sha256Hash: "c".repeat(64),
        uploadedAt: ahora,
        createdAt: ahora,
        updatedAt: ahora
      })
      .execute();
    const input = {
      projectId: proyecto,
      eventType: "EVIDENCE_ANCHOR" as const,
      commitment: "c".repeat(64),
      reference: evidenceId,
      evidenceId
    };
    const { espia, llego, soltar } = enLaCola("anchorCommitment");
    try {
      const primero = anclarEvidenciaUnaVez(input);
      await llego;
      const { id } = await db
        .selectFrom("OnChainEvent")
        .select("id")
        .where("evidenceId", "=", evidenceId)
        .executeTakeFirstOrThrow();
      await envejecer(id);

      expect(await anclarEvidenciaUnaVez(input)).toMatchObject({ nuevo: false, evento: { id } });
      soltar();
      await primero;
      expect(espia).toHaveBeenCalledTimes(1);
    } finally {
      soltar();
      espia.mockRestore();
    }
  });
});

describe("el alta de un proyecto", () => {
  it("mientras se ancla la primera etapa, las que esperan no se acuñan aparte", async () => {
    const token = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password })
    ).body.token;
    const { espia, llego, soltar } = enLaCola("openThread");
    try {
      const name = `En vuelo ${createId()}`;
      const alta = request(app)
        .post("/api/v1/developer/projects")
        .set("Authorization", `Bearer ${token}`)
        .send({ name, slug: `en-vuelo-${createId()}`, latitude: -34.6, longitude: -58.4 })
        .then((res) => res);
      await llego;
      const ultima = await db
        .selectFrom("Stage")
        .innerJoin("Project", "Project.id", "Stage.projectId")
        .select("Stage.id")
        .where("Project.name", "=", name)
        .orderBy("Stage.sequenceOrder", "desc")
        .executeTakeFirstOrThrow();
      expect(await retryStageMint(ultima.id)).toMatchObject({ code: "STAGE_THREAD_BEHIND" });
      soltar();
      const res = await alta;
      expect(res.status).toBe(201);
      expect(espia).toHaveBeenCalledTimes(res.body.stages.length);
    } finally {
      soltar();
      espia.mockRestore();
    }
  });
});

describe("la confirmación de un anclaje recién enviado (EFF-CONF)", () => {
  it("en una red real no se pregunta: queda Pending con su TXID, y lo confirma la lectura", async () => {
    const puerto = anchorPort();
    const modo = puerto.mode;
    const pregunta = vi.spyOn(puerto, "confirmedAt");
    Object.defineProperty(puerto, "mode", { value: "real", configurable: true });
    try {
      const evento = await anchorCommitmentEvent({
        projectId: proyecto,
        eventType: "PAYMENT_RELEASE",
        commitment: "d".repeat(64),
        reference: createId()
      });
      expect(evento).toMatchObject({ status: "Pending", txid: expect.any(String) });
      expect(pregunta).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(puerto, "mode", { value: modo, configurable: true });
      pregunta.mockRestore();
    }
  });
});
