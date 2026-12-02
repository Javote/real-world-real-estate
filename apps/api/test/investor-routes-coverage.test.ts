import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

const login = (f: { email: string; password: string }) =>
  request(app).post("/api/v1/auth/login").send({ email: f.email, password: f.password });

let tokenInvestor: string;
let unidadId: string;
let proyectoId: string;

beforeAll(async () => {
  tokenInvestor = (await login(FIXTURES.investor)).body.token;

  unidadId = (
    await db
      .selectFrom("Unit")
      .select("id")
      .where("unitReference", "=", FIXTURES.unidad.unitReference)
      .executeTakeFirstOrThrow()
  ).id;

  proyectoId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
});

afterAll(async () => {
  await db.destroy();
});

describe("favoritos", () => {
  it("agregar contra un proyecto que no existe da 404", async () => {
    const res = await request(app)
      .post(`/api/v1/investor/favorites/${createId()}`)
      .set("Authorization", `Bearer ${tokenInvestor}`);

    expect(res.status).toBe(404);
    expect(res.body.message).toBe("Project not found");
  });

  it("agregar, listar y quitar — el ciclo completo", async () => {
    const alta = await request(app)
      .post(`/api/v1/investor/favorites/${proyectoId}`)
      .set("Authorization", `Bearer ${tokenInvestor}`);
    expect(alta.status).toBe(204);

    const listado = await request(app)
      .get("/api/v1/investor/favorites")
      .set("Authorization", `Bearer ${tokenInvestor}`);
    expect(listado.body.map((p: { id: string }) => p.id)).toContain(proyectoId);
    const favorito = listado.body.find((p: { id: string }) => p.id === proyectoId);
    expect(Array.isArray(favorito.stages)).toBe(true);

    const denuevo = await request(app)
      .post(`/api/v1/investor/favorites/${proyectoId}`)
      .set("Authorization", `Bearer ${tokenInvestor}`);
    expect(denuevo.status).toBe(204);

    const baja = await request(app)
      .delete(`/api/v1/investor/favorites/${proyectoId}`)
      .set("Authorization", `Bearer ${tokenInvestor}`);
    expect(baja.status).toBe(204);

    const listadoFinal = await request(app)
      .get("/api/v1/investor/favorites")
      .set("Authorization", `Bearer ${tokenInvestor}`);
    expect(listadoFinal.body.map((p: { id: string }) => p.id)).not.toContain(proyectoId);
  });
});

describe("GET /investor/units/:id", () => {
  it("trae la unidad con sus stages, cada uno con su estado de anclaje", async () => {
    const res = await request(app)
      .get(`/api/v1/investor/units/${unidadId}`)
      .set("Authorization", `Bearer ${tokenInvestor}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(unidadId);
    expect(Array.isArray(res.body.stages)).toBe(true);
  });

  it("el anclaje de cada stage es el de su paquete de evidencia, terminado o no (M2-D4 P9)", async () => {
    const ahora = new Date();
    const etapa = async (sequenceOrder: number, state: "InProgress" | "Completed") => {
      const id = createId();
      await db
        .insertInto("Stage")
        .values({
          id,
          projectId: proyectoId,
          name: `P9 ${sequenceOrder}`,
          sequenceOrder,
          state,
          certifiedAt: state === "Completed" ? ahora : null,
          validationCritical: false,
          createdAt: ahora,
          updatedAt: ahora
        })
        .execute();
      return id;
    };
    const evento = (fila: {
      stageId: string;
      eventType: "EVIDENCE_ANCHOR" | "STAGE_TRANSITION";
      referenceId: string | null;
      txid: string;
      eventIndex: number;
    }) =>
      db
        .insertInto("OnChainEvent")
        .values({
          id: createId(),
          projectId: proyectoId,
          evidenceId: null,
          fromState: null,
          toState: fila.eventType === "STAGE_TRANSITION" ? "Completed" : null,
          commitment: null,
          status: "Confirmed",
          network: "Preprod",
          outputRef: null,
          blockTimestamp: ahora,
          createdAt: ahora,
          updatedAt: ahora,
          ...fila
        })
        .execute();

    const enCurso = await etapa(901, "InProgress");
    const bundleId = createId();
    await db
      .insertInto("EvidenceBundle")
      .values({
        id: bundleId,
        projectId: proyectoId,
        stageId: enCurso,
        commitmentHash: "c".repeat(64),
        createdById: null,
        createdAt: ahora
      })
      .execute();
    await evento({
      stageId: enCurso,
      eventType: "EVIDENCE_ANCHOR",
      referenceId: bundleId,
      txid: "e".repeat(64),
      eventIndex: 90_001
    });

    const terminadaSinEvidencia = await etapa(902, "Completed");
    await evento({
      stageId: terminadaSinEvidencia,
      eventType: "STAGE_TRANSITION",
      referenceId: null,
      txid: "f".repeat(64),
      eventIndex: 90_002
    });

    const res = await request(app)
      .get(`/api/v1/investor/units/${unidadId}`)
      .set("Authorization", `Bearer ${tokenInvestor}`);

    const deLaEtapa = (stageId: string) =>
      res.body.stages.find((s: { stageId: string }) => s.stageId === stageId);
    expect(deLaEtapa(enCurso)).toMatchObject({ bundleId, txid: "e".repeat(64) });
    expect(deLaEtapa(terminadaSinEvidencia)).toMatchObject({ bundleId: null, txid: null });
  });
});

describe("GET /investor/units/:id/dossier/export.pdf", () => {
  it("con artefactos de verdad (no un dossier vacío), el PDF los lista", async () => {
    await db
      .insertInto("Stage")
      .values({
        id: createId(),
        projectId: proyectoId,
        name: "Etapa para el dossier",
        sequenceOrder: 777,
        state: "Pending",
        validationCritical: false,
        createdAt: new Date(),
        updatedAt: new Date()
      })
      .execute();

    const res = await request(app)
      .get(`/api/v1/investor/units/${unidadId}/dossier/export.pdf`)
      .set("Authorization", `Bearer ${tokenInvestor}`)
      .buffer(true)
      .parse((res, cb) => {
        const trozos: Buffer[] = [];
        res.on("data", (t: Buffer) => trozos.push(t));
        res.on("end", () => cb(null, Buffer.concat(trozos)));
      });

    expect(res.status).toBe(200);
    const texto = (res.body as Buffer).toString("latin1");
    expect(texto).toContain("Etapa para el dossier");
  });
});

describe("GET /investor/units/:id/news", () => {
  it("trae los eventos on-chain del proyecto de la unidad", async () => {
    const res = await request(app)
      .get(`/api/v1/investor/units/${unidadId}/news`)
      .set("Authorization", `Bearer ${tokenInvestor}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe("GET /investor/notifications?unitId=", () => {
  it("filtra por unitId cuando se pasa explícito", async () => {
    const notificacionId = createId();
    await db
      .insertInto("Notification")
      .values({
        id: notificacionId,
        userId: (
          await db
            .selectFrom("User")
            .select("id")
            .where("email", "=", FIXTURES.investor.email)
            .executeTakeFirstOrThrow()
        ).id,
        category: "stage",
        titleKey: "notifications.stage.completed",
        paramsJson: null,
        unitId: unidadId,
        readAt: null,
        createdAt: new Date()
      })
      .execute();

    const res = await request(app)
      .get(`/api/v1/investor/notifications?unitId=${unidadId}`)
      .set("Authorization", `Bearer ${tokenInvestor}`);

    expect(res.status).toBe(200);
    expect(res.body.every((n: { unitId: string | null }) => n.unitId === unidadId)).toBe(true);
    expect(res.body.some((n: { id: string }) => n.id === notificacionId)).toBe(true);
  });
});

describe("POST /investor/invitations/:id/decline", () => {
  // Una unidad propia, reservada y sin contrato: la del fixture está vendida, y rechazar nunca
  // deshace una venta (AUDITORIA-2026-12-01 H5).
  async function crearInvitacionPendiente() {
    const ahora = new Date();
    const id = createId();
    const unitId = createId();
    await db
      .insertInto("Unit")
      .values({
        id: unitId,
        projectId: proyectoId,
        unitReference: `DECLINE-${unitId}`,
        status: "reserved",
        priceMinorUnits: 5_000_000,
        currency: "USD",
        investorId: null,
        createdAt: ahora,
        updatedAt: ahora
      })
      .execute();
    await db
      .insertInto("Invitation")
      .values({
        id,
        projectId: proyectoId,
        unitId,
        investorEmail: FIXTURES.investor.email,
        amountMinorUnits: 5_000_000,
        currency: "USD",
        status: "pending",
        createdById: null,
        createdAt: ahora,
        respondedAt: null
      })
      .execute();
    return { id, unitId };
  }

  it("rechaza y devuelve la unidad a available", async () => {
    const { id: invitacionId, unitId } = await crearInvitacionPendiente();

    const res = await request(app)
      .post(`/api/v1/investor/invitations/${invitacionId}/decline`)
      .set("Authorization", `Bearer ${tokenInvestor}`);
    expect(res.status).toBe(204);

    const invitacion = await db
      .selectFrom("Invitation")
      .select(["status", "respondedAt"])
      .where("id", "=", invitacionId)
      .executeTakeFirstOrThrow();
    expect(invitacion.status).toBe("declined");
    expect(invitacion.respondedAt).not.toBeNull();

    const unidad = await db
      .selectFrom("Unit")
      .select("status")
      .where("id", "=", unitId)
      .executeTakeFirstOrThrow();
    expect(unidad.status).toBe("available");
  });

  it("rechazar una invitación ya respondida da 409", async () => {
    const { id: invitacionId } = await crearInvitacionPendiente();

    const primera = await request(app)
      .post(`/api/v1/investor/invitations/${invitacionId}/decline`)
      .set("Authorization", `Bearer ${tokenInvestor}`);
    expect(primera.status).toBe(204);

    const segunda = await request(app)
      .post(`/api/v1/investor/invitations/${invitacionId}/decline`)
      .set("Authorization", `Bearer ${tokenInvestor}`);
    expect(segunda.status).toBe(409);
    expect(segunda.body.message).toBe("Invitation already declined");
  });
});
