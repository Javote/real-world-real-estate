import { afterAll, describe, expect, it } from "vitest";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { sql } from "../src/lib/kysely.js";
import { FIXTURES } from "./global-setup.js";
import { medirViajes } from "./helpers/viajes.js";

const usuario = (email: string) =>
  db.selectFrom("User").select("email").where("email", "=", email).execute();

afterAll(async () => {
  await db.destroy();
});

describe("las lecturas que salen juntas van en un viaje", () => {
  it("cada una recibe sus filas, en el orden en que se pidió", async () => {
    let filas: unknown;
    const medida = await medirViajes(async () => {
      filas = await Promise.all([
        usuario(FIXTURES.admin.email),
        usuario("nadie@example.com"),
        usuario(FIXTURES.activo.email)
      ]);
    });

    expect(medida.sql).toEqual(["BATCH(3)"]);
    expect(filas).toEqual([
      [{ email: FIXTURES.admin.email }],
      [],
      [{ email: FIXTURES.activo.email }]
    ]);
  });

  it("una sola no arma lote", async () => {
    const medida = await medirViajes(() => usuario(FIXTURES.admin.email));

    expect(medida.sql).toEqual([expect.stringContaining("select")]);
  });

  it("si una falla, solo ella recibe el error", async () => {
    const [bien, mal] = await Promise.allSettled([
      usuario(FIXTURES.admin.email),
      db.selectFrom("User").select(sql`columna_inexistente`.as("x")).execute()
    ]);

    expect(bien).toEqual({ status: "fulfilled", value: [{ email: FIXTURES.admin.email }] });
    expect(mal).toMatchObject({
      status: "rejected",
      reason: { message: expect.stringContaining("columna_inexistente") }
    });
  });

  it("adentro de una transacción leen lo que la transacción escribió", async () => {
    const id = createId();
    const deshacer = new Error("deshacer");

    await expect(
      db.transaction().execute(async (trx) => {
        await trx
          .insertInto("AuditLog")
          .values({
            id,
            actorUserId: null,
            action: "PRUEBA",
            entityType: "Project",
            entityId: id,
            metadataJson: null,
            createdAt: new Date()
          })
          .execute();
        const [a, b] = await Promise.all([
          trx.selectFrom("AuditLog").select("id").where("id", "=", id).execute(),
          trx.selectFrom("AuditLog").select("id").where("entityId", "=", id).execute()
        ]);
        expect([a, b]).toEqual([[{ id }], [{ id }]]);
        throw deshacer;
      })
    ).rejects.toBe(deshacer);
  });
});
