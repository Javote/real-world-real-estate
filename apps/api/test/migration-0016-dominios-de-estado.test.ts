import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  DISPUTE_OUTCOMES,
  DISPUTE_STATUSES,
  DOSSIER_STATUSES,
  INVITATION_STATUSES,
  ONCHAIN_EVENT_STATUSES,
  PROJECT_STATUSES,
  STAGE_STATES,
  UNIT_STATUSES
} from "@plataforma/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createId } from "../src/db/id.js";
import { applyPendingMigrations, MIGRATIONS_DIR } from "../src/db/migrate.js";
import { createClient } from "../src/lib/libsql-client.js";

const MIGRACION = "0016_dominios_de_estado.sql";

type Valor = string | number | null;
type Fila = Record<string, Valor>;

let client: ReturnType<typeof createClient>;
let anteriores: string;
let entero = 0;

// Completa las columnas `NOT NULL` sin default con valores únicos: cada caso nombra solo lo que prueba.
async function insertar(tabla: string, valores: Fila): Promise<string> {
  const columnas = (await client.execute(`PRAGMA table_info(${tabla})`)).rows;
  const fila: Fila = {};
  for (const col of columnas) {
    const nombre = col.name as string;
    if (col.notnull && col.dflt_value === null && !(nombre in valores)) {
      fila[nombre] = String(col.type).toLowerCase() === "integer" ? ++entero : createId();
    }
  }
  Object.assign(fila, valores);
  const nombres = Object.keys(fila);
  await client.execute({
    sql: `INSERT INTO ${tabla} (${nombres.join(", ")}) VALUES (${nombres.map(() => "?").join(", ")})`,
    args: nombres.map((n) => fila[n] ?? null)
  });
  return fila.id as string;
}

async function actualizar(tabla: string, id: string, valores: Fila): Promise<void> {
  const nombres = Object.keys(valores);
  await client.execute({
    sql: `UPDATE ${tabla} SET ${nombres.map((n) => `${n} = ?`).join(", ")} WHERE id = ?`,
    args: [...nombres.map((n) => valores[n] ?? null), id]
  });
}

const leer = async (tabla: string, id: string) =>
  (await client.execute({ sql: `SELECT * FROM ${tabla} WHERE id = ?`, args: [id] })).rows[0];

const VALIDA: Record<string, Fila> = {
  Project: { status: "planning" },
  Stage: { state: "Pending", certifiedAt: null },
  OnChainEvent: { status: "Pending", txid: null, blockTimestamp: null },
  Unit: { status: "available", investorId: null },
  Invitation: { status: "pending" },
  CertifierInvitation: { status: "pending" },
  Dossier: { status: "compiled" },
  Dispute: { status: "Open", outcome: null }
};

beforeAll(async () => {
  // Las migraciones de antes, en un directorio aparte: así se plantan las filas viejas antes de la 0016.
  anteriores = mkdtempSync(path.join(tmpdir(), "migraciones-antes-0016-"));
  for (const archivo of readdirSync(MIGRATIONS_DIR).filter(
    (a) => a.endsWith(".sql") && a < MIGRACION
  )) {
    copyFileSync(path.join(MIGRATIONS_DIR, archivo), path.join(anteriores, archivo));
  }

  client = createClient({ url: ":memory:" });
  await client.execute("PRAGMA foreign_keys = OFF");
  await applyPendingMigrations(client, anteriores);
});

afterAll(() => {
  client.close();
  rmSync(anteriores, { recursive: true, force: true });
});

describe("migración 0016 — los dominios de estado, en la base", () => {
  describe("sobre una base con filas que no cumplen (Preprod)", () => {
    let vendidaSinComprador: string;
    let libreConContrato: string;

    beforeAll(async () => {
      vendidaSinComprador = await insertar("Unit", { status: "sold", investorId: null });
      libreConContrato = await insertar("Unit", { status: "available", investorId: null });
      await insertar("Contract", { unitId: libreConContrato });

      copyFileSync(path.join(MIGRATIONS_DIR, MIGRACION), path.join(anteriores, MIGRACION));
      expect(await applyPendingMigrations(client, anteriores)).toEqual([MIGRACION]);
    });

    it("no toca ninguna fila, y lo que no guarda se sigue editando", async () => {
      await actualizar("Unit", vendidaSinComprador, { priceMinorUnits: 1 });
      await actualizar("Unit", libreConContrato, { priceMinorUnits: 2 });

      expect(await leer("Unit", vendidaSinComprador)).toMatchObject({
        status: "sold",
        investorId: null,
        priceMinorUnits: 1
      });
      expect(await leer("Unit", libreConContrato)).toMatchObject({ status: "available" });
    });

    it("lo que guarda, no: la unidad con contrato no se reserva", async () => {
      await expect(actualizar("Unit", libreConContrato, { status: "reserved" })).rejects.toThrow(
        "Unit con Contract vuelve a la venta"
      );
    });

    it("corrida dos veces (regla 8), la segunda no falla", async () => {
      const sentencias = readFileSync(path.join(MIGRATIONS_DIR, MIGRACION), "utf-8")
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      await expect(client.batch(sentencias, "write")).resolves.toBeDefined();
    });
  });

  describe("todo estado del enum de shared entra, y uno ajeno no", () => {
    const conLoQuePide: Record<string, (valor: string) => Fila> = {
      Stage: (v) => ({ state: v, certifiedAt: v === "Completed" ? 1 : null }),
      OnChainEvent: (v) => ({
        status: v,
        txid: v === "Confirmed" ? "t" : null,
        network: v === "Confirmed" ? "Preprod" : null,
        blockTimestamp: v === "Confirmed" ? 1 : null
      }),
      Unit: (v) => ({ status: v, investorId: v === "sold" ? "comprador" : null }),
      Dispute: (v) => ({ status: v, outcome: v === "Resolved" ? DISPUTE_OUTCOMES[0] : null })
    };

    it.each([
      ["Project", PROJECT_STATUSES],
      ["Stage", STAGE_STATES],
      ["OnChainEvent", ONCHAIN_EVENT_STATUSES],
      ["Unit", UNIT_STATUSES],
      ["Invitation", INVITATION_STATUSES],
      ["CertifierInvitation", INVITATION_STATUSES],
      ["Dossier", DOSSIER_STATUSES],
      ["Dispute", DISPUTE_STATUSES]
    ] as const)("%s", async (tabla, dominio) => {
      const columna = tabla === "Stage" ? "state" : "status";
      const fila = conLoQuePide[tabla] ?? ((v: string) => ({ [columna]: v }));

      for (const valor of dominio) {
        await expect(insertar(tabla, fila(valor))).resolves.toEqual(expect.any(String));
      }

      const id = await insertar(tabla, VALIDA[tabla]!);
      await expect(insertar(tabla, { [columna]: "fuera" })).rejects.toThrow("fuera de dominio");
      await expect(actualizar(tabla, id, { [columna]: "fuera" })).rejects.toThrow(
        "fuera de dominio"
      );
    });

    it("el outcome de la disputa también", async () => {
      for (const outcome of DISPUTE_OUTCOMES) {
        await insertar("Dispute", { status: "Resolved", outcome });
      }
      await expect(insertar("Dispute", { status: "Resolved", outcome: "fuera" })).rejects.toThrow(
        "Dispute.outcome fuera de dominio"
      );
    });
  });

  describe("las combinaciones de H12, al insertar y al actualizar", () => {
    it.each([
      ["Stage", { state: "Completed", certifiedAt: null }, "Stage Completed sii certifiedAt"],
      ["Stage", { state: "InProgress", certifiedAt: 1 }, "Stage Completed sii certifiedAt"],
      [
        "OnChainEvent",
        { status: "Confirmed", txid: null, blockTimestamp: 1 },
        "OnChainEvent Confirmed sin txid o sin blockTimestamp"
      ],
      [
        "OnChainEvent",
        { status: "Confirmed", txid: "t", network: "Preprod", blockTimestamp: null },
        "OnChainEvent Confirmed sin txid o sin blockTimestamp"
      ],
      [
        "OnChainEvent",
        { status: "Failed", txid: "t", network: "Preprod" },
        "OnChainEvent Failed con txid"
      ],
      ["Unit", { status: "sold", investorId: null }, "Unit sold sin investorId"],
      ["Dispute", { status: "Resolved", outcome: null }, "Dispute Resolved sii outcome"],
      ["Dispute", { status: "Open", outcome: "Dismissed" }, "Dispute Resolved sii outcome"]
    ] as const)("%s %j", async (tabla, valores, mensaje) => {
      await expect(insertar(tabla, valores)).rejects.toThrow(mensaje);

      const id = await insertar(tabla, VALIDA[tabla]!);
      await expect(actualizar(tabla, id, valores)).rejects.toThrow(mensaje);
    });

    it("un evento Pending recibe su TXID sin cambiar de estado, y después se confirma", async () => {
      const id = await insertar("OnChainEvent", VALIDA.OnChainEvent!);
      const txid = createId();

      await actualizar("OnChainEvent", id, { txid, network: "Preprod" });
      await actualizar("OnChainEvent", id, { status: "Confirmed", blockTimestamp: 1 });

      expect(await leer("OnChainEvent", id)).toMatchObject({ status: "Confirmed", txid });
    });
  });

  describe("la unidad y su contrato (H4, H5)", () => {
    it("vender sin contrato no entra; con el contrato insertado antes, como la aceptación, sí", async () => {
      const id = await insertar("Unit", { status: "reserved", investorId: null });

      await expect(
        actualizar("Unit", id, { status: "sold", investorId: "comprador" })
      ).rejects.toThrow("Unit sold sin Contract");

      await insertar("Contract", { unitId: id });
      await actualizar("Unit", id, { status: "sold", investorId: "comprador" });
      expect(await leer("Unit", id)).toMatchObject({ status: "sold" });
    });

    it.each(["available", "reserved"])("con contrato, no vuelve a %s", async (estado) => {
      const id = await insertar("Unit", { status: "sold", investorId: "comprador" });
      await insertar("Contract", { unitId: id });

      await expect(actualizar("Unit", id, { status: estado })).rejects.toThrow(
        "Unit con Contract vuelve a la venta"
      );
    });

    it("una vendida no pierde a su comprador", async () => {
      const id = await insertar("Unit", { status: "sold", investorId: "comprador" });

      await expect(actualizar("Unit", id, { investorId: null })).rejects.toThrow(
        "Unit sold sin investorId"
      );
    });
  });

  describe("una sola invitación pendiente por unidad (H6)", () => {
    it("la segunda pendiente choca con el índice; una rechazada al lado, no", async () => {
      const unitId = await insertar("Unit", VALIDA.Unit!);
      await insertar("Invitation", { unitId, status: "declined" });
      await insertar("Invitation", { unitId, status: "pending" });

      await expect(insertar("Invitation", { unitId, status: "pending" })).rejects.toThrow(
        "UNIQUE constraint failed: Invitation.unitId"
      );
    });
  });
});
