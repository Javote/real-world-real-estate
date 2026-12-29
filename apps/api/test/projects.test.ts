import { createHash } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import { siguienteOrden } from "./helpers/stages.js";

type Metodo = "get" | "post" | "patch" | "delete";

let admin: string;
let dev: string;
let proyecto: string;

const entrar = async ({ email, password }: { email: string; password: string }) =>
  (await request(app).post("/api/v1/auth/login").send({ email, password })).body.token as string;

const idDe = async (email: string) =>
  (await db.selectFrom("User").select("id").where("email", "=", email).executeTakeFirstOrThrow())
    .id;

const pedir = (metodo: Metodo, path: string, token: string, cuerpo?: object) =>
  request(app)
    [metodo](`/api/v1/projects${path}`)
    .set("Authorization", `Bearer ${token}`)
    .send(cuerpo);

const crear = (cambios: object = {}) =>
  pedir("post", "", admin, {
    name: "De prueba",
    slug: `de-prueba-${createId()}`,
    latitude: -34.6,
    longitude: -58.4,
    ...cambios
  });

const auditDe = async (entityId: string) =>
  (await db.selectFrom("AuditLog").select("action").where("entityId", "=", entityId).execute()).map(
    (a) => a.action
  );

async function crearEtapa(
  projectId: string,
  state: "Pending" | "InProgress" = "Pending"
): Promise<string> {
  const ahora = new Date();
  const id = createId();
  await db
    .insertInto("Stage")
    .values({
      id,
      projectId,
      name: "Etapa de prueba",
      sequenceOrder: siguienteOrden(),
      state,
      validationCritical: false,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  return id;
}

beforeAll(async () => {
  admin = await entrar(FIXTURES.admin);
  dev = await entrar(FIXTURES.activo);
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

describe("el proyecto: alta, cambio y baja, del admin", () => {
  it("crea, corrige y borra, y cada paso queda en el audit", async () => {
    const creado = await crear({ estimatedDelivery: "2030-06-01T00:00:00.000Z" });
    expect(creado.status).toBe(201);
    expect(creado.body).toMatchObject({
      status: "planning",
      totalUnits: 0,
      estimatedDelivery: "2030-06-01T00:00:00.000Z"
    });
    const { id } = creado.body;

    const nombre = await pedir("patch", `/${id}`, admin, { name: "Renombrado" });
    expect(nombre.body).toMatchObject({
      name: "Renombrado",
      estimatedDelivery: "2030-06-01T00:00:00.000Z"
    });
    const entrega = await pedir("patch", `/${id}`, admin, {
      estimatedDelivery: "2031-01-01T00:00:00Z"
    });
    expect(entrega.body.estimatedDelivery).toBe("2031-01-01T00:00:00.000Z");

    expect((await pedir("delete", `/${id}`, admin)).status).toBe(204);
    expect(
      await db.selectFrom("Project").select("id").where("id", "=", id).executeTakeFirst()
    ).toBeUndefined();
    expect((await auditDe(id)).sort()).toEqual([
      "CREATE_PROJECT",
      "DELETE_PROJECT",
      "UPDATE_PROJECT",
      "UPDATE_PROJECT"
    ]);
  });

  it("un slug que ya existe es 409 al crear y al corregir, y no audita", async () => {
    const repetido = await crear({ slug: FIXTURES.proyecto.slug });
    expect(repetido.status).toBe(409);
    expect(repetido.body.code).toBe("RESOURCE_ALREADY_EXISTS");

    const { id } = (await crear()).body;
    const cambio = await pedir("patch", `/${id}`, admin, { slug: FIXTURES.proyecto.slug });
    expect(cambio.status).toBe(409);
    expect(cambio.body.code).toBe("RESOURCE_ALREADY_EXISTS");
    expect(await auditDe(id)).toEqual(["CREATE_PROJECT"]);
  });

  it("sobre uno que no existe: corregir es 404, borrar es 204, y ninguno audita", async () => {
    const id = createId();
    expect((await pedir("patch", `/${id}`, admin, { name: "x" })).status).toBe(404);
    expect((await pedir("delete", `/${id}`, admin)).status).toBe(204);
    expect(await auditDe(id)).toEqual([]);
  });

  it("una entrega que no es un instante de verdad es 400", async () => {
    for (const estimatedDelivery of ["2030", "2030-02-30T00:00:00Z", "2030-01-01T99:00:00Z"]) {
      expect((await crear({ estimatedDelivery })).status).toBe(400);
    }
  });
});

describe("GET /projects", () => {
  it("lista los del usuario, y filtra por estado, ciudad y texto", async () => {
    const { id } = (await crear({ city: "Rosario" })).body;
    const ids = async (query: string, token = admin) =>
      ((await pedir("get", query, token)).body as { id: string }[]).map((p) => p.id);

    expect(await ids("", dev)).toContain(proyecto);
    expect(await ids("", dev)).not.toContain(id);
    expect(await ids("?status=planning")).toContain(id);
    expect(await ids("?status=in_progress")).not.toContain(id);
    expect(await ids("?city=Rosario")).toEqual([id]);
    expect(await ids("?q=rosar&sort=delivery")).toEqual([id]);
    expect(await ids("?bbox=-59,-35,-58,-34&city=Rosario&sort=name")).toEqual([id]);
    expect(await ids("?bbox=0,0,1,1&city=Rosario")).toEqual([]);
  });
});

describe("los miembros", () => {
  it("a los compradores los ven el developer y el admin; un comprador, solo a sí mismo; el certifier, a ninguno (M2-D1)", async () => {
    const ver = async (token: string) => {
      const detalle = await pedir("get", `/${proyecto}`, token).expect(200);
      const lista = await pedir("get", `/${proyecto}/members`, token).expect(200);
      expect(detalle.body.members).toEqual(lista.body);
      return (lista.body as { membershipRole: string; user: { email: string } }[])
        .map((m) => `${m.membershipRole} ${m.user.email}`)
        .sort();
    };

    const losQueNoCompran = [
      `developer ${FIXTURES.activo.email}`,
      `verifier ${FIXTURES.certificador.email}`
    ];
    const elComprador = `buyer ${FIXTURES.investor.email}`;
    const todos = [`buyer ${FIXTURES.activo.email}`, elComprador, ...losQueNoCompran].sort();
    expect(await ver(await entrar(FIXTURES.investor))).toEqual([elComprador, ...losQueNoCompran]);
    expect(await ver(await entrar(FIXTURES.certificador))).toEqual(losQueNoCompran);
    expect(await ver(dev)).toEqual(todos);
    expect(await ver(admin)).toEqual(todos);
  });

  it("sumar uno es 201 con su audit; repetirlo, 409; y uno que no existe, 400", async () => {
    const { id } = (await crear()).body;
    const sumar = (userId: string) =>
      pedir("post", `/${id}/members`, admin, { userId, membershipRole: "buyer" });
    const ajeno = await idDe(FIXTURES.ajeno.email);

    const nuevo = await sumar(ajeno);
    expect(nuevo.status).toBe(201);
    expect(nuevo.body).toMatchObject({ userId: ajeno, projectId: id, membershipRole: "buyer" });
    expect(await auditDe(nuevo.body.id)).toEqual(["ADD_PROJECT_MEMBER"]);

    const repetido = await sumar(ajeno);
    expect(repetido.status).toBe(409);
    expect(repetido.body.code).toBe("RESOURCE_ALREADY_EXISTS");

    const inventado = await sumar("no-existe-este-id");
    expect(inventado.status).toBe(400);
    expect(inventado.body.code).toBe("RELATED_RESOURCE_NOT_FOUND");
  });

  it("invitar dos veces al mismo certifier es 409, y a un proyecto que no existe, 404", async () => {
    const { id } = (await crear()).body;
    const certifierId = await idDe(FIXTURES.certificador.email);
    const invitar = (projectId: string) =>
      pedir("post", `/${projectId}/certifier-invitations`, admin, { certifierId });

    expect((await invitar(id)).status).toBe(201);
    const otra = await invitar(id);
    expect(otra.status).toBe(409);
    expect(otra.body.code).toBe("INVITATION_ALREADY_PENDING");
    expect((await invitar(createId())).status).toBe(404);
  });
});

describe("los documentos y el edificio", () => {
  it("un documento sin TXID sale Pending (regla 17)", async () => {
    const ahora = new Date();
    const nombre = `sin-anclar-${createId()}.pdf`;
    await db
      .insertInto("Evidence")
      .values({
        id: createId(),
        projectId: proyecto,
        stageId: null,
        uploadedById: await idDe(FIXTURES.activo.email),
        evidenceType: "photo",
        category: "progress",
        authoritative: false,
        originalFilename: nombre,
        storedFilename: nombre,
        storagePath: `/tmp/no-existe/${nombre}`,
        mimeType: "application/pdf",
        sizeBytes: 1,
        sha256Hash: createHash("sha256").update(nombre).digest("hex"),
        uploadedAt: ahora,
        createdAt: ahora,
        updatedAt: ahora
      })
      .execute();

    const { body } = await pedir("get", `/${proyecto}/documents`, dev);
    expect(
      (body as { originalFilename: string }[]).find((d) => d.originalFilename === nombre)
    ).toMatchObject({ anchorStatus: "Pending", txid: null });
    expect(JSON.stringify(body)).not.toContain("storagePath");
  });

  it("el edificio agrupa por piso y ordena las unidades como se leen", async () => {
    const { id } = (await crear()).body;
    const ahora = new Date();
    await db
      .insertInto("Unit")
      .values(
        [
          ["UF 10", 1],
          ["UF 2", 1],
          ["UF 30", 2]
        ].map(([unitReference, floor]) => ({
          id: createId(),
          projectId: id as string,
          unitReference: unitReference as string,
          floor: floor as number,
          status: "available",
          createdAt: ahora,
          updatedAt: ahora
        }))
      )
      .execute();

    const { body } = await pedir("get", `/${id}/building-schematic`, admin);
    expect(
      (body as { floor: number; units: { unitReference: string }[] }[]).map((p) => [
        p.floor,
        p.units.map((u) => u.unitReference)
      ])
    ).toEqual([
      [2, ["UF 30"]],
      [1, ["UF 2", "UF 10"]]
    ]);
  });
});

describe("la obra", () => {
  it("las etapas dicen si tienen hilo, y el detalle trae su evidencia y sus eventos", async () => {
    const id = await crearEtapa(proyecto);
    const lista = await pedir("get", `/${proyecto}/stages`, dev);
    expect(
      (lista.body as { id: string; hasOnChainThread: boolean }[]).find((e) => e.id === id)
        ?.hasOnChainThread
    ).toBe(false);

    const detalle = await pedir("get", `/${proyecto}/stages/${id}`, dev);
    expect(detalle.status).toBe(200);
    expect(detalle.body).toMatchObject({
      id,
      policy: null,
      evidences: [],
      bundle: null,
      hasOnChainThread: false,
      events: []
    });
  });

  it("una etapa de otro proyecto es 404, para verla y para reintentar su anclaje", async () => {
    const ajena = await crearEtapa((await crear()).body.id);
    expect((await pedir("get", `/${proyecto}/stages/${ajena}`, admin)).status).toBe(404);
    const reintento = await pedir("post", `/${proyecto}/stages/${ajena}/retry-anchor`, admin);
    expect(reintento.status).toBe(404);
    expect(reintento.body.message).toBe("Stage does not belong to project");
  });

  it.each([
    ["InProgress", 409, "STAGE_ALREADY_ADVANCED"],
    ["Pending", 404, "STAGE_CREATED_EVENT_NOT_FOUND"]
  ] as const)("reintentar el anclaje de una %s sin hilo es %i %s", async (estado, status, code) => {
    const id = await crearEtapa(proyecto, estado);
    const res = await pedir("post", `/${proyecto}/stages/${id}/retry-anchor`, admin);
    expect(res.status).toBe(status);
    expect(res.body.code).toBe(code);
  });
});
