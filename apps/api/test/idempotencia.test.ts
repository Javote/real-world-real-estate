import { createHash } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { rutasIdempotentes } from "../src/lib/route-inventory.js";
import { RECLAMO_DE_IDEMPOTENCIA_MS } from "../src/platform/idempotencia.js";
import { compuerta } from "./helpers/compuerta.js";
import { usuarioConSesion } from "./helpers/sesion.js";

// SPEC-701 R3: las tres altas aceptan `Idempotency-Key`, y la misma clave con el mismo body no crea
// dos veces. Un developer propio, así nada de lo que cuenta este archivo lo toca otro.

let dev: { id: string; token: string };
let proyecto: string;

const huella = (body: unknown) => createHash("sha256").update(JSON.stringify(body)).digest("hex");

const altaDeUnidad = (body: object, clave?: string, token = dev.token) => {
  const pedido = request(app)
    .post(`/api/v1/developer/projects/${proyecto}/units`)
    .set("Authorization", `Bearer ${token}`);
  return (clave === undefined ? pedido : pedido.set("Idempotency-Key", clave)).send(body);
};

const unidadesConReferencia = async (unitReference: string) =>
  (
    await db
      .selectFrom("Unit")
      .select("id")
      .where("projectId", "=", proyecto)
      .where("unitReference", "=", unitReference)
      .execute()
  ).length;

beforeAll(async () => {
  dev = await usuarioConSesion("developer", "idem");
  const res = await request(app)
    .post("/api/v1/developer/projects")
    .set("Authorization", `Bearer ${dev.token}`)
    .send({ name: "Idempotencia", slug: `idem-${dev.id}`, latitude: -34.6, longitude: -58.4 });
  proyecto = res.body.id;
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db.destroy();
});

describe("qué rutas aceptan Idempotency-Key", () => {
  it("son las tres altas: sumar otra es la revisión de que su respuesta se puede repetir", () => {
    expect(rutasIdempotentes().sort()).toEqual([
      "POST /api/v1/developer/projects",
      "POST /api/v1/developer/projects/:id/invitations",
      "POST /api/v1/developer/projects/:id/units"
    ]);
  });
});

describe("POST /developer/projects con Idempotency-Key", () => {
  it("el reintento devuelve el mismo proyecto, marcado como repetido, y no crea otro", async () => {
    const body = {
      name: "Torre idem",
      slug: `torre-idem-${dev.id}`,
      latitude: -34.6,
      longitude: -58.4
    };
    const alta = () =>
      request(app)
        .post("/api/v1/developer/projects")
        .set("Authorization", `Bearer ${dev.token}`)
        .set("Idempotency-Key", "alta-proyecto-1")
        .send(body);

    const primera = await alta();
    const segunda = await alta();

    expect(primera.status).toBe(201);
    expect(primera.headers["idempotent-replayed"]).toBeUndefined();
    expect(segunda.status).toBe(201);
    expect(segunda.headers["idempotent-replayed"]).toBe("true");
    expect(segunda.headers["content-type"]).toMatch(/application\/json/);
    expect(segunda.body).toEqual(primera.body);
    expect(primera.body.stages).toHaveLength(10);

    const proyectos = await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", body.slug)
      .execute();
    expect(proyectos).toHaveLength(1);
  });
});

describe("POST /developer/projects con Idempotency-Key: los bordes del HttpApi", () => {
  const alta = (clave: string, cuerpo: object | string) =>
    request(app)
      .post("/api/v1/developer/projects")
      .set("Authorization", `Bearer ${dev.token}`)
      .set("Idempotency-Key", clave)
      .set("Content-Type", "application/json")
      .send(cuerpo);
  const cuerpoDe = (slug: string) => ({
    name: "Bordes",
    slug: `${slug}-${dev.id}`,
    latitude: -34.6,
    longitude: -58.4
  });

  it("una clave con forma inválida es 400", async () => {
    const res = await alta("con espacio", cuerpoDe("invalida"));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Invalid Idempotency-Key header");
  });

  it("un cuerpo que no entra, o un JSON roto, suelta la clave", async () => {
    expect((await alta("borde-1", { name: "sin slug" })).status).toBe(400);
    expect((await alta("borde-1", "{roto")).status).toBe(400);
    const buena = await alta("borde-1", cuerpoDe("suelta"));
    expect(buena.status).toBe(201);
    expect(buena.headers["idempotent-replayed"]).toBeUndefined();
  });

  it("mientras la primera corre, la segunda es 409 IDEMPOTENCY_IN_PROGRESS", async () => {
    const guardar = compuerta("updateTable", "IdempotencyKey");
    const primera = alta("borde-2", cuerpoDe("en-curso")).then((r) => r);
    await guardar.llego;
    const segunda = await alta("borde-2", cuerpoDe("en-curso"));
    guardar.soltar();

    expect(segunda.status).toBe(409);
    expect(segunda.body.code).toBe("IDEMPOTENCY_IN_PROGRESS");
    expect((await primera).status).toBe(201);
  });
});

describe("POST /developer/projects/:id/units con Idempotency-Key", () => {
  it("sin header, cada pedido es un alta", async () => {
    expect((await altaDeUnidad({ unitReference: "SIN-1" })).status).toBe(201);
    expect((await altaDeUnidad({ unitReference: "SIN-2" })).status).toBe(201);
  });

  it("el reintento devuelve la misma unidad y no crea otra", async () => {
    const primera = await altaDeUnidad({ unitReference: "U-1", floor: 1 }, "unidad-1");
    const segunda = await altaDeUnidad({ unitReference: "U-1", floor: 1 }, "unidad-1");

    expect(primera.status).toBe(201);
    expect(segunda.status).toBe(201);
    expect(segunda.body.id).toBe(primera.body.id);
    expect(await unidadesConReferencia("U-1")).toBe(1);
  });

  it("una clave con forma inválida es 400 y no crea nada", async () => {
    const res = await altaDeUnidad({ unitReference: "U-MAL" }, "con espacio");

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Idempotency-Key/);
    expect(await unidadesConReferencia("U-MAL")).toBe(0);
  });

  it("la misma clave con otro body es 409 IDEMPOTENCY_KEY_REUSED, no la respuesta de la primera", async () => {
    await altaDeUnidad({ unitReference: "U-2" }, "unidad-2");
    const res = await altaDeUnidad({ unitReference: "U-3" }, "unidad-2");

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(await unidadesConReferencia("U-3")).toBe(0);
  });

  it("la misma clave en otra ruta es 409 IDEMPOTENCY_KEY_REUSED", async () => {
    const body = { unitReference: "U-4" };
    await altaDeUnidad(body, "unidad-4");
    const res = await request(app)
      .post("/api/v1/developer/projects")
      .set("Authorization", `Bearer ${dev.token}`)
      .set("Idempotency-Key", "unidad-4")
      .send(body);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("la clave es de cada usuario: otro developer con la misma clave hace su propia alta", async () => {
    const otro = await usuarioConSesion("developer", "idem-otro");
    await db
      .insertInto("ProjectMember")
      .values({
        id: createId(),
        userId: otro.id,
        projectId: proyecto,
        membershipRole: "developer",
        createdAt: new Date()
      })
      .execute();

    const mia = await altaDeUnidad({ unitReference: "U-5" }, "compartida");
    const suya = await altaDeUnidad({ unitReference: "U-6" }, "compartida", otro.token);

    expect(mia.status).toBe(201);
    expect(suya.status).toBe(201);
    expect(suya.body.id).not.toBe(mia.body.id);
  });

  it("una respuesta de error suelta la clave: el reintento corregido corre de nuevo", async () => {
    const sinBody = await request(app)
      .post(`/api/v1/developer/projects/${proyecto}/units`)
      .set("Authorization", `Bearer ${dev.token}`)
      .set("Idempotency-Key", "unidad-7");
    const mala = await altaDeUnidad({ unitReference: "" }, "unidad-7");
    const buena = await altaDeUnidad({ unitReference: "U-7" }, "unidad-7");

    expect(sinBody.status).toBe(400);
    expect(mala.status).toBe(400);
    expect(buena.status).toBe(201);
    expect(buena.headers["idempotent-replayed"]).toBeUndefined();
    expect(await unidadesConReferencia("U-7")).toBe(1);
  });

  it("mientras la primera corre, la segunda es 409 IDEMPOTENCY_IN_PROGRESS y no crea", async () => {
    // Frena la primera justo antes de guardar su respuesta: ya creó, todavía no contestó.
    const guardar = compuerta("updateTable", "IdempotencyKey");
    const primera = altaDeUnidad({ unitReference: "U-8" }, "unidad-8").then((r) => r);
    await guardar.llego;

    const segunda = await altaDeUnidad({ unitReference: "U-8" }, "unidad-8");
    guardar.soltar();

    expect(segunda.status).toBe(409);
    expect(segunda.body.code).toBe("IDEMPOTENCY_IN_PROGRESS");
    expect((await primera).status).toBe(201);
    expect(await unidadesConReferencia("U-8")).toBe(1);
  });

  it("si la primera suelta la clave entre el reclamo perdido y la lectura, es 409 en curso: que reintente", async () => {
    const body = { unitReference: "U-9" };
    const ruta = `POST /api/v1/developer/projects/${proyecto}/units`;
    await db
      .insertInto("IdempotencyKey")
      .values({
        id: createId(),
        userId: dev.id,
        key: "unidad-9",
        ruta,
        huella: huella(body),
        createdAt: new Date()
      })
      .execute();
    const leer = compuerta("selectFrom", "IdempotencyKey");

    const pedido = altaDeUnidad(body, "unidad-9").then((r) => r);
    await leer.llego;
    await db.deleteFrom("IdempotencyKey").where("key", "=", "unidad-9").execute();
    leer.soltar();
    const res = await pedido;

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("IDEMPOTENCY_IN_PROGRESS");
    expect(await unidadesConReferencia("U-9")).toBe(0);
  });

  it("un reclamo abandonado se retoma con el mismo body, y con otro sigue siendo de la primera", async () => {
    const body = { unitReference: "U-10" };
    const ruta = `POST /api/v1/developer/projects/${proyecto}/units`;
    await db
      .insertInto("IdempotencyKey")
      .values({
        id: createId(),
        userId: dev.id,
        key: "unidad-10",
        ruta,
        huella: huella(body),
        createdAt: new Date(Date.now() - RECLAMO_DE_IDEMPOTENCIA_MS - 1000)
      })
      .execute();

    const otro = await altaDeUnidad({ unitReference: "U-11" }, "unidad-10");
    const mismo = await altaDeUnidad(body, "unidad-10");
    const repetido = await altaDeUnidad(body, "unidad-10");

    expect(otro.status).toBe(409);
    expect(otro.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(mismo.status).toBe(201);
    expect(repetido.headers["idempotent-replayed"]).toBe("true");
    expect(repetido.body.id).toBe(mismo.body.id);
    expect(await unidadesConReferencia("U-10")).toBe(1);
  });

  it("si no puede guardar la respuesta, la manda igual y lo dice en el log", async () => {
    const original = db.updateTable.bind(db);
    vi.spyOn(db, "updateTable").mockImplementation(((tabla: string) =>
      tabla === "IdempotencyKey"
        ? {
            set: () => ({ where: () => ({ execute: () => Promise.reject(new Error("caída")) }) })
          }
        : original(tabla as never)) as unknown as typeof db.updateTable);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await altaDeUnidad({ unitReference: "U-12" }, "unidad-12");

    expect(res.status).toBe(201);
    expect(res.body.unitReference).toBe("U-12");
    expect(log).toHaveBeenCalledWith(
      "[idempotencia] no se guardó el resultado del reclamo",
      expect.any(Error)
    );
  });
});

describe("POST /developer/projects/:id/invitations con Idempotency-Key", () => {
  it("el reintento devuelve la misma invitación: no la confunde con la unidad ya reservada", async () => {
    const unidad = (await altaDeUnidad({ unitReference: "INV-1" })).body.id as string;
    const body = {
      unitId: unidad,
      investorEmail: "comprador-idem@example.com",
      amountMinorUnits: 100_000,
      currency: "USD"
    };
    const invitar = () =>
      request(app)
        .post(`/api/v1/developer/projects/${proyecto}/invitations`)
        .set("Authorization", `Bearer ${dev.token}`)
        .set("Idempotency-Key", "invitacion-1")
        .send(body);

    const primera = await invitar();
    const segunda = await invitar();

    expect(primera.status).toBe(201);
    expect(segunda.status).toBe(201);
    expect(segunda.body.id).toBe(primera.body.id);

    const invitaciones = await db
      .selectFrom("Invitation")
      .select("id")
      .where("unitId", "=", unidad)
      .execute();
    expect(invitaciones).toHaveLength(1);
  });
});
