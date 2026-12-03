import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyPendingMigrations, MIGRATIONS_DIR } from "../src/db/migrate.js";
import { createClient } from "../src/lib/libsql-client.js";

const MIGRACION = "0019_sin_estado_de_proyecto.sql";

let client: ReturnType<typeof createClient>;
let anteriores: string;

const columnasDeProject = async () =>
  (await client.execute("PRAGMA table_info(Project)")).rows.map((c) => c.name as string);

beforeAll(async () => {
  anteriores = mkdtempSync(path.join(tmpdir(), "migraciones-antes-0019-"));
  for (const archivo of readdirSync(MIGRATIONS_DIR).filter(
    (a) => a.endsWith(".sql") && a < MIGRACION
  )) {
    copyFileSync(path.join(MIGRATIONS_DIR, archivo), path.join(anteriores, archivo));
  }

  client = createClient({ url: ":memory:" });
  await client.execute("PRAGMA foreign_keys = OFF");
  await applyPendingMigrations(client, anteriores);

  await client.execute(
    `INSERT INTO Project (id, name, slug, latitude, longitude, totalUnits, status, createdAt, updatedAt)
     VALUES ('p1', 'Torre', 'torre', -34.6, -58.4, 12, 'delayed', 1, 1)`
  );

  copyFileSync(path.join(MIGRATIONS_DIR, MIGRACION), path.join(anteriores, MIGRACION));
  expect(await applyPendingMigrations(client, anteriores)).toEqual([MIGRACION]);
});

afterAll(() => {
  client.close();
  rmSync(anteriores, { recursive: true, force: true });
});

describe("migración 0019 — Project.status se va (D-110)", () => {
  it("borra la columna y sus dos triggers, y no toca el resto de la fila", async () => {
    expect(await columnasDeProject()).not.toContain("status");
    const triggers = await client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'Project'"
    );
    expect(triggers.rows).toEqual([]);

    const fila = (await client.execute("SELECT * FROM Project WHERE id = 'p1'")).rows[0];
    expect(fila).toMatchObject({ name: "Torre", slug: "torre", totalUnits: 12 });
  });

  it("un proyecto nuevo entra sin estado", async () => {
    await client.execute(
      `INSERT INTO Project (id, name, slug, latitude, longitude, totalUnits, createdAt, updatedAt)
       VALUES ('p2', 'Otra', 'otra', -34.6, -58.4, 0, 1, 1)`
    );
    expect((await client.execute("SELECT count(*) AS n FROM Project")).rows[0]?.n).toBe(2);
  });

  it("corrida dos veces (regla 8), la segunda falla sin tocar nada", async () => {
    const sentencias = readFileSync(path.join(MIGRATIONS_DIR, MIGRACION), "utf-8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    await expect(client.batch(sentencias, "write")).rejects.toThrow();
    expect((await client.execute("SELECT count(*) AS n FROM Project")).rows[0]?.n).toBe(2);
  });
});
