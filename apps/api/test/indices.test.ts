import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyPendingMigrations, MIGRATIONS_DIR } from "../src/db/migrate.js";
import { createClient } from "../src/lib/libsql-client.js";

let client: ReturnType<typeof createClient>;

const filas = async (sql: string) => (await client.execute(sql)).rows;
const plan = async (sql: string) =>
  (await filas(`EXPLAIN QUERY PLAN ${sql}`)).map((f) => String(f.detail)).join(" / ");

beforeAll(async () => {
  client = createClient({ url: ":memory:" });
  await applyPendingMigrations(client, MIGRATIONS_DIR);
});

afterAll(() => client.close());

describe("los índices del esquema", () => {
  it.each([
    ["OnChainEvent", "projectId"],
    ["ProjectMember", "projectId"],
    ["CertifierInvitation", "projectId"],
    ["OnChainEvent", "stageId"],
    ["OnChainEvent", "status"],
    ["Favorite", "userId"]
  ])("buscar en %s por %s no recorre la tabla", async (tabla, columna) => {
    expect(await plan(`SELECT * FROM ${tabla} WHERE ${columna} = 'x'`)).toMatch(/^SEARCH/);
  });

  it("ninguno es el prefijo de otro de su tabla: se escribiría dos veces por nada", async () => {
    // Uno parcial o único no sobra: uno cubre menos filas y el otro es una restricción.
    const indices = await filas(`
      SELECT t.name AS tabla, i.name AS indice, i."unique" AS unico, i.partial AS parcial,
             (SELECT group_concat(name, ',') FROM pragma_index_info(i.name)) AS columnas
      FROM sqlite_master t, pragma_index_list(t.name) i
      WHERE t.type = 'table'`);
    const sobrantes = indices.filter(
      (a) =>
        !a.unico &&
        !a.parcial &&
        indices.some(
          (b) =>
            b.indice !== a.indice &&
            b.tabla === a.tabla &&
            !b.parcial &&
            `${b.columnas},`.startsWith(`${a.columnas},`)
        )
    );
    expect(sobrantes.map((i) => i.indice)).toEqual([]);
  });
});
