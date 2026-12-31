import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyPendingMigrations, MIGRATIONS_DIR } from "../src/db/migrate.js";
import { createClient } from "../src/lib/libsql-client.js";

const MIGRACION = "0020_politica_de_la_etapa.sql";

let client: ReturnType<typeof createClient>;
let anteriores: string;

async function etapa(id: string, projectId: string, sequenceOrder: number) {
  await client.execute({
    sql: `INSERT INTO Stage (id, projectId, name, sequenceOrder, state, validationCritical, createdAt, updatedAt)
          VALUES (?, ?, 'Etapa', ?, 'Pending', 1, 1, 1)`,
    args: [id, projectId, sequenceOrder]
  });
}

const pesos = async (projectId: string) =>
  (
    await client.execute({
      sql: "SELECT weightBps FROM Stage WHERE projectId = ? ORDER BY sequenceOrder",
      args: [projectId]
    })
  ).rows.map((f) => f.weightBps);

beforeAll(async () => {
  anteriores = mkdtempSync(path.join(tmpdir(), "migraciones-antes-0020-"));
  for (const archivo of readdirSync(MIGRATIONS_DIR).filter(
    (a) => a.endsWith(".sql") && a < MIGRACION
  )) {
    copyFileSync(path.join(MIGRATIONS_DIR, archivo), path.join(anteriores, archivo));
  }

  client = createClient({ url: ":memory:" });
  await client.execute("PRAGMA foreign_keys = OFF");
  await applyPendingMigrations(client, anteriores);

  for (let i = 1; i <= 10; i++) await etapa(`a${i}`, "diez", i);
  for (let i = 1; i <= 3; i++) await etapa(`b${i}`, "tres", i);

  copyFileSync(path.join(MIGRATIONS_DIR, MIGRACION), path.join(anteriores, MIGRACION));
  expect(await applyPendingMigrations(client, anteriores)).toEqual([MIGRACION]);
});

afterAll(() => {
  client.close();
  rmSync(anteriores, { recursive: true, force: true });
});

describe("migración 0020 — el peso de la etapa y su política (D-112)", () => {
  it("reparte 10000 en partes iguales y el resto va a la última etapa", async () => {
    expect(await pesos("diez")).toEqual(Array(10).fill(1000));
    expect(await pesos("tres")).toEqual([3333, 3333, 3334]);
  });

  it("una etapa nueva sin peso toma 1000", async () => {
    await etapa("c1", "nuevo", 1);
    expect(await pesos("nuevo")).toEqual([1000]);
  });

  it("ninguna etapa de antes tiene política: sus hilos son v1", async () => {
    expect((await client.execute("SELECT count(*) AS n FROM StagePolicy")).rows[0]?.n).toBe(0);
    await client.execute(
      `INSERT INTO StagePolicy (stageId, signers, createdAt) VALUES ('c1', '{}', 1)`
    );
    expect(
      (await client.execute("SELECT deadline FROM StagePolicy WHERE stageId = 'c1'")).rows[0]
        ?.deadline
    ).toBe(0);
  });

  it("corrida dos veces (regla 8), la segunda falla sin tocar nada", async () => {
    const sentencias = readFileSync(path.join(MIGRATIONS_DIR, MIGRACION), "utf-8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    await expect(client.batch(sentencias, "write")).rejects.toThrow();
    expect(await pesos("tres")).toEqual([3333, 3333, 3334]);
  });
});
