import { createHash } from "node:crypto";
import type { OnChainEventType } from "@plataforma/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { sembrarUnidadVendida } from "../src/db/fixtures.js";
import { createId } from "../src/db/id.js";
import { reanclar } from "../src/domain/anchoring.js";
import { anchorPort } from "../src/lib/anchor.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { compuerta } from "./helpers/compuerta.js";
import { crearStageMinteado } from "./helpers/stages.js";

// AUDITORIA-2026-12-01 H10 y H11: un anclaje por commitment `Failed`, o declarado sin TXID y vencido,
// tiene un camino de vuelta que no es un script a mano. Lo reanclan firmar y liberar de nuevo, y el
// barrido de `POST /evidence/reconcile`.

const login = async (f: { email: string; password: string }): Promise<string> =>
  (await request(app).post("/api/v1/auth/login").send(f)).body.token;

let proyecto: string;
let investor: string;
let actor: string;
let tokenNotario: string;
let tokenDev: string;
let tokenInvestor: string;
let tokenAdmin: string;

beforeAll(async () => {
  proyecto = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  investor = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.investor.email)
      .executeTakeFirstOrThrow()
  ).id;
  actor = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.activo.email)
      .executeTakeFirstOrThrow()
  ).id;
  tokenNotario = await login(FIXTURES.notario);
  tokenDev = await login(FIXTURES.activo);
  tokenInvestor = await login(FIXTURES.investor);
  tokenAdmin = await login(FIXTURES.admin);
});

afterAll(async () => {
  await db.destroy();
});

/** Hace fallar el próximo `anchorCommitment` del puerto, como Blockfrost caído. */
function fallaElProximoAnclaje() {
  const puerto = anchorPort();
  const original = puerto.anchorCommitment;
  puerto.anchorCommitment = async () => {
    puerto.anchorCommitment = original;
    throw new Error("Blockfrost 503");
  };
}

const eventosDe = (referenceId: string) =>
  db.selectFrom("OnChainEvent").selectAll().where("referenceId", "=", referenceId).execute();

const evento = (id: string) =>
  db.selectFrom("OnChainEvent").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

/**
 * Un evento por commitment plantado en un estado dado, como lo deja un anclaje que no salió. Nace en
 * el 2000 para que el barrido, que toma los más viejos primero, lo vea antes que los de otros tests;
 * el vencimiento mira `updatedAt`.
 */
async function plantar(
  eventType: OnChainEventType,
  status: "Failed" | "Pending",
  hace = 0
): Promise<string> {
  const id = createId();
  const tocado = new Date(Date.now() - hace);
  await db
    .insertInto("OnChainEvent")
    .values({
      id,
      projectId: proyecto,
      stageId: null,
      evidenceId: null,
      referenceId: createId(),
      eventIndex: 0,
      eventType,
      fromState: null,
      toState: null,
      commitment: createHash("sha256").update(id).digest("hex"),
      status,
      txid: null,
      network: null,
      outputRef: null,
      blockTimestamp: null,
      createdAt: new Date(Date.UTC(2000, 0, 1)),
      updatedAt: tocado
    })
    .execute();
  return id;
}

const ONCE_MINUTOS = 11 * 60_000;

describe("firmar de nuevo reancla la firma que quedó sin anclar", () => {
  it("el mismo evento pasa de Failed a tener TXID, sin otro evento", async () => {
    const { unitId } = await sembrarUnidadVendida(db, {
      projectId: proyecto,
      investorId: investor,
      unitReference: `REANCLAR-${createId()}`,
      floor: 1,
      sizeM2: 40,
      priceMinorUnits: 5_000_000,
      currency: "USD"
    });
    const { id } = await db
      .selectFrom("Dossier")
      .select("id")
      .where("unitId", "=", unitId)
      .executeTakeFirstOrThrow();
    const { masterHash } = (
      await request(app)
        .get(`/api/v1/notary/dossiers/${id}`)
        .set("Authorization", `Bearer ${tokenNotario}`)
    ).body;
    const firmar = () =>
      request(app)
        .post(`/api/v1/notary/dossiers/${id}/sign`)
        .set("Authorization", `Bearer ${tokenNotario}`)
        .send({ masterHash });

    fallaElProximoAnclaje();
    const primera = await firmar();
    expect(primera.status).toBe(201);
    expect(primera.body.anchor.status).toBe("Failed");

    const segunda = await firmar();
    expect(segunda.status).toBe(200);
    expect(segunda.body.anchor.txid).toEqual(expect.any(String));

    const eventos = await eventosDe(id);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]!.id).toBe(primera.body.anchor.id);
  });
});

describe("liberar de nuevo reancla la liberación que quedó sin anclar", () => {
  it("el segundo pedido devuelve la liberación y su evento ya tiene TXID", async () => {
    const total = 1_000_000;
    const unidad = await request(app)
      .post(`/api/v1/developer/projects/${proyecto}/units`)
      .set("Authorization", `Bearer ${tokenDev}`)
      .send({
        unitReference: `R${createId().slice(0, 12)}`,
        priceMinorUnits: total,
        currency: "USD"
      });
    await request(app)
      .post(`/api/v1/developer/projects/${proyecto}/invitations`)
      .set("Authorization", `Bearer ${tokenDev}`)
      .send({
        unitId: unidad.body.id,
        investorEmail: FIXTURES.investor.email,
        amountMinorUnits: total,
        currency: "USD"
      });
    const invitacion = await db
      .selectFrom("Invitation")
      .select("id")
      .where("unitId", "=", unidad.body.id)
      .executeTakeFirstOrThrow();
    const contrato = (
      await request(app)
        .post(`/api/v1/investor/invitations/${invitacion.id}/accept`)
        .set("Authorization", `Bearer ${tokenInvestor}`)
    ).body.contract.id as string;

    const orden = 993_001;
    const stage = await crearStageMinteado({
      projectId: proyecto,
      name: "reanclar",
      sequenceOrder: orden,
      validationCritical: false,
      actorUserId: actor
    });
    for (const [state, token] of [
      ["InProgress", tokenDev],
      ["Completed", tokenAdmin]
    ] as const) {
      await request(app)
        .patch(`/api/v1/stages/${stage.id}/state`)
        .set("Authorization", `Bearer ${token}`)
        .send({ state });
    }

    const liberar = () =>
      request(app)
        .post(`/api/v1/developer/contracts/${contrato}/releases/${orden}`)
        .set("Authorization", `Bearer ${tokenDev}`)
        .send({ amountMinorUnits: total });

    fallaElProximoAnclaje();
    const primera = await liberar();
    expect(primera.status).toBe(201);
    expect(primera.body.anchor.status).toBe("Failed");

    const segunda = await liberar();
    expect(segunda.status).toBe(200);
    expect(segunda.body.id).toBe(primera.body.id);

    const eventos = await eventosDe(primera.body.id);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]!.txid).toEqual(expect.any(String));
  });
});

describe("el barrido de POST /evidence/reconcile", () => {
  it("reancla los Failed y los declarados vencidos, y deja lo demás", async () => {
    const fallido = await plantar("INVITATION_ACCEPTED", "Failed");
    const vencido = await plantar("PAYMENT_RELEASE", "Pending", ONCE_MINUTOS);
    const enVuelo = await plantar("DOSSIER_SIGNATURE", "Pending");
    const evidencia = await plantar("EVIDENCE_ANCHOR", "Failed");

    const res = await request(app)
      .post("/api/v1/evidence/reconcile")
      .set("Authorization", `Bearer ${tokenAdmin}`);

    expect(res.status).toBe(200);
    const reanclados = res.body.reanclados.map((r: { eventId: string }) => r.eventId);
    expect(reanclados).toEqual(expect.arrayContaining([fallido, vencido]));
    expect(reanclados).not.toContain(enVuelo);
    expect(reanclados).not.toContain(evidencia);

    for (const id of [fallido, vencido])
      expect((await evento(id)).txid).toEqual(expect.any(String));
    expect((await evento(enVuelo)).txid).toBeNull();
    expect((await evento(evidencia)).status).toBe("Failed");
  });

  it("uno que vuelve a fallar queda Failed y no sale en la respuesta", async () => {
    const id = await plantar("INVITATION_ACCEPTED", "Failed");
    fallaElProximoAnclaje();

    const res = await request(app)
      .post("/api/v1/evidence/reconcile")
      .set("Authorization", `Bearer ${tokenAdmin}`);

    expect(res.body.reanclados.map((r: { eventId: string }) => r.eventId)).not.toContain(id);
    expect((await evento(id)).status).toBe("Failed");
  });
});

describe("reanclar", () => {
  it("dos a la vez sobre el mismo evento: lo ancla uno solo", async () => {
    const id = await plantar("DOSSIER_SIGNATURE", "Failed");
    const anclar = vi.spyOn(anchorPort(), "anchorCommitment");

    const gate = compuerta("updateTable", "OnChainEvent");
    const primero = reanclar(id);
    await gate.llego;
    const segundo = await reanclar(id);
    gate.soltar();

    expect(await primero).toBeNull();
    expect(segundo?.txid).toEqual(expect.any(String));
    expect(anclar).toHaveBeenCalledTimes(1);
    anclar.mockRestore();
  });

  it("con el puerto apagado no reclama nada", async () => {
    const id = await plantar("DOSSIER_SIGNATURE", "Failed");
    const puerto = anchorPort();
    const modo = puerto.mode;
    Object.defineProperty(puerto, "mode", { value: "disabled", configurable: true });
    try {
      expect(await reanclar(id)).toBeNull();
    } finally {
      Object.defineProperty(puerto, "mode", { value: modo, configurable: true });
    }
    expect((await evento(id)).status).toBe("Failed");
  });

  it("un evento que ya tiene TXID no se toca", async () => {
    const id = await plantar("DOSSIER_SIGNATURE", "Failed");
    const anclado = await reanclar(id);
    expect(anclado?.txid).toEqual(expect.any(String));
    expect(await reanclar(id)).toBeNull();
  });
});
