import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createId } from "../src/db/id.js";
import { notify, notifyUnitInvestors } from "../src/domain/notify.js";
import { agregadosDeProyectos } from "../src/domain/project-aggregates.js";
import { db } from "../src/lib/db.js";
import { leerDeLaUnidad } from "../src/modules/dossier/casos.js";
import { capaDeProduccion } from "../src/platform/servicios/correr.js";
import { FIXTURES } from "./global-setup.js";

let proyecto: string;

beforeAll(async () => {
  proyecto = (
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

async function crearUnidad(reference: string, investorId: string | null) {
  const id = createId();
  const ahora = new Date();
  await db
    .insertInto("Unit")
    .values({
      id,
      projectId: proyecto,
      unitReference: reference,
      status: investorId ? "sold" : "available",
      priceMinorUnits: 5_000_000,
      currency: "USD",
      investorId,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  return id;
}

describe("notify — la notificación sin unitId", () => {
  it("queda con unitId null, no undefined", async () => {
    const usuario = (
      await db
        .selectFrom("User")
        .select("id")
        .where("email", "=", FIXTURES.activo.email)
        .executeTakeFirstOrThrow()
    ).id;

    await notify({
      userId: usuario,
      category: "document",
      titleKey: "notifications.evidence.uploaded"
    });

    const fila = await db
      .selectFrom("Notification")
      .selectAll()
      .where("userId", "=", usuario)
      .where("titleKey", "=", "notifications.evidence.uploaded")
      .orderBy("createdAt", "desc")
      .executeTakeFirstOrThrow();

    expect(fila.unitId).toBeNull();
  });
});

describe("notifyUnitInvestors — sin params", () => {
  it('paramsJson queda null, no undefined ni "undefined"', async () => {
    const investorId = (
      await db
        .selectFrom("User")
        .select("id")
        .where("email", "=", FIXTURES.investor.email)
        .executeTakeFirstOrThrow()
    ).id;
    const unitId = await crearUnidad(`SPEC018-A5-SIN-PARAMS-${createId()}`, investorId);

    await notifyUnitInvestors([{ unitId, investorId }], {
      category: "document",
      titleKey: "notifications.evidence.uploaded"
    });

    const fila = await db
      .selectFrom("Notification")
      .selectAll()
      .where("unitId", "=", unitId)
      .executeTakeFirstOrThrow();

    expect(fila.paramsJson).toBeNull();
  });
});

describe("la forma vieja de domain/ se traga el error hasta A4 (SPEC-613 §La decisión)", () => {
  const entrada = { userId: "no-existe", category: "stage" as const, titleKey: "test.falla" };

  it.each([
    ["notify", () => notify(entrada), "[notify] no se pudo registrar la notificación"],
    [
      "notifyUnitInvestors",
      () => notifyUnitInvestors([{ unitId: "u-no-existe", investorId: "no-existe" }], entrada),
      "[notify] no se pudieron registrar las notificaciones"
    ]
  ])("si %s falla, lo loguea y no tira", async (_nombre, llamar, mensaje) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(llamar()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(mensaje, expect.objectContaining({ titleKey: "test.falla" }));
    log.mockRestore();
  });

  it("notifyUnitInvestors sin unidades no consulta la base", async () => {
    const insertar = vi.spyOn(db, "insertInto");
    await notifyUnitInvestors([], { category: "stage", titleKey: "test.nada" });
    expect(insertar).not.toHaveBeenCalled();
    insertar.mockRestore();
  });
});

describe("el dossier de una unidad que no lo tiene", () => {
  it("es NOT_FOUND, y leerlo no lo crea", async () => {
    const unitId = createId();
    const error = await Effect.runPromise(
      leerDeLaUnidad(unitId).pipe(Effect.flip, Effect.provide(capaDeProduccion))
    );
    expect(error._tag).toBe("NOT_FOUND");
    const filas = await db
      .selectFrom("Dossier")
      .select("id")
      .where("unitId", "=", unitId)
      .execute();
    expect(filas).toEqual([]);
  });
});

describe("agregadosDeProyectos de un proyecto sin etapas ni unidades", () => {
  it("da cero etapas, avance 0 y sin precio ni medidas", async () => {
    const agregadoDe = await agregadosDeProyectos(
      db.selectFrom("Project").select("id").where("id", "=", createId())
    );
    expect(agregadoDe("vacio")).toEqual({
      stageCount: 0,
      progress: 0,
      priceFromMinorUnits: null,
      priceCurrency: null,
      sizeMinM2: null,
      sizeMaxM2: null
    });
  });
});

describe("agregadosDeProyectos — una sola moneda entre las unidades con precio", () => {
  it('da el precio "desde": la unidad más barata en esa moneda', async () => {
    const barata = await crearUnidad(`SPEC018-A5-PRECIO-BARATA-${createId()}`, null);
    await db
      .updateTable("Unit")
      .set({ priceMinorUnits: 3_000_000, currency: "USD" })
      .where("id", "=", barata)
      .execute();
    const cara = await crearUnidad(`SPEC018-A5-PRECIO-CARA-${createId()}`, null);
    await db
      .updateTable("Unit")
      .set({ priceMinorUnits: 9_000_000, currency: "USD" })
      .where("id", "=", cara)
      .execute();

    const agregadoDe = await agregadosDeProyectos(
      db.selectFrom("Project").select("id").where("id", "=", proyecto)
    );
    const agregado = agregadoDe(proyecto);

    expect(agregado.priceCurrency).toBe("USD");
    expect(agregado.priceFromMinorUnits).toBeLessThanOrEqual(3_000_000);
  });
});
