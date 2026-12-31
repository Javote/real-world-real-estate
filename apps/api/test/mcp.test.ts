import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { emitir, revocar } from "../src/db/agente-token.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { ANOTACIONES_POR_CLASE, type ToolDelCatalogo } from "../src/platform/catalogo-de-tools.js";
import {
  catalogoVivo,
  pedidoDeTool,
  ROL_FUERA_DE_V1,
  ROLES_DE_V1,
  reportarErrorDeMcp,
  SOLO_TOKENS_DE_AGENTE,
  toolVisible
} from "../src/platform/mcp.js";
import { FIXTURES } from "./global-setup.js";
import { usuarioConSesion } from "./helpers/sesion.js";

// P3 (SPEC-701 R7): `/mcp` sirve el catálogo de P2 a un token de agente de un developer, filtrado por
// su alcance, y cada tool llama a la API por loopback con el mismo `Authorization`.

type Tool = { name: string; annotations: Record<string, boolean> };
type Respuesta = { result?: Record<string, unknown>; error?: { code: number; message: string } };

const ACEPTA = "application/json, text/event-stream";

/** El SDK contesta en SSE: el resultado es el `data:` del único evento. */
function mensaje(texto: string): Respuesta {
  const data = texto.split("\n").find((linea) => linea.startsWith("data: "));
  return JSON.parse(data ? data.slice("data: ".length) : texto) as Respuesta;
}

function rpc(token: string, method: string, params?: object, headers: Record<string, string> = {}) {
  return request(app)
    .post("/mcp")
    .set("Authorization", `Bearer ${token}`)
    .set("Accept", ACEPTA)
    .set(headers)
    .send({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) });
}

async function listar(token: string): Promise<Tool[]> {
  const res = await rpc(token, "tools/list");
  expect(res.status).toBe(200);
  return mensaje(res.text).result!.tools as Tool[];
}

async function llamar(
  token: string,
  name: string,
  args: object,
  headers: Record<string, string> = {}
): Promise<{ isError: boolean; contenido: unknown }> {
  const res = await rpc(token, "tools/call", { name, arguments: args }, headers);
  expect(res.status).toBe(200);
  const resultado = mensaje(res.text).result as {
    isError: boolean;
    content: { type: string; text: string }[];
  };
  return { isError: resultado.isError, contenido: JSON.parse(resultado.content[0]!.text) };
}

let escritura: string;
let lectura: string;
let comprador: string;
let projectId: string;

beforeAll(async () => {
  process.env.MCP_HABILITADO = "true";
  escritura = (await emitir(FIXTURES.activo.email, "mcp-escritura", "escritura")).token;
  lectura = (await emitir(FIXTURES.activo.email, "mcp-lectura", "lectura")).token;
  comprador = (await emitir(FIXTURES.investor.email, "mcp-comprador", "lectura")).token;
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
});

afterEach(() => {
  process.env.MCP_HABILITADO = "true";
  delete process.env.MCP_RATE_LIMIT_MAX;
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db.destroy();
});

describe("la puerta de /mcp", () => {
  it("apagado (el default) es una ruta que no existe", async () => {
    delete process.env.MCP_HABILITADO;
    const res = await rpc(escritura, "tools/list");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Not found" });
  });

  it("no le responde a un navegador: con Origin es 403 y sin headers de CORS", async () => {
    for (const origen of ["http://localhost:3000", "null"]) {
      const res = await rpc(escritura, "tools/list", undefined, { Origin: origen });
      expect(res.status).toBe(403);
      expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    }
  });

  it("sin credencial, o con un token revocado, es 401", async () => {
    const sin = await request(app).post("/mcp").set("Accept", ACEPTA).send({});
    expect(sin.status).toBe(401);

    const { token, tokenId } = await emitir(FIXTURES.activo.email, "mcp-revocado", "lectura");
    await revocar(tokenId);
    const revocado = await rpc(token, "tools/list");
    expect(revocado.status).toBe(401);
    expect(revocado.body).toEqual({ message: "Invalid token" });
  });

  it("la sesión de la web no entra: /mcp es solo para tokens de agente", async () => {
    const web = await usuarioConSesion("developer", "mcp-web");
    const res = await rpc(web.token, "tools/list");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: SOLO_TOKENS_DE_AGENTE });
  });

  it("entran el developer y el buyer; un rol que no está en la lista es 403 aunque tenga token", async () => {
    expect(ROLES_DE_V1).toEqual(["developer", "buyer"]);
    const { token } = await emitir(FIXTURES.investor.email, "mcp-fuera", "lectura");
    vi.spyOn(ROLES_DE_V1, "includes").mockReturnValue(false);
    const res = await rpc(token, "tools/list");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ message: ROL_FUERA_DE_V1 });
  });

  it("el limitador cuenta por usuario, no por IP", async () => {
    const otro = await usuarioConSesion("developer", "mcp-limite");
    const { token } = await emitir(otro.email, "mcp-limite", "lectura");
    process.env.MCP_RATE_LIMIT_MAX = "1";

    expect((await rpc(token, "tools/list")).status).toBe(200);
    const pasado = await rpc(token, "tools/list");
    expect(pasado.status).toBe(429);
    expect(pasado.body).toEqual({ message: "Too many requests" });
    expect((await rpc(escritura, "tools/list")).status).toBe(200);
  });

  it("sin estado: GET y DELETE (las operaciones de sesión de 2025) son 405", async () => {
    const res = await request(app)
      .get("/mcp")
      .set("Authorization", `Bearer ${escritura}`)
      .set("Accept", ACEPTA);
    expect(res.status).toBe(405);
  });

  it("atiende el handshake de 2025, que es el default del cliente oficial", async () => {
    const res = await rpc(escritura, "initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0.0" }
    });
    expect(res.status).toBe(200);
    expect(mensaje(res.text).result).toMatchObject({
      serverInfo: { name: "propnexus" },
      capabilities: { tools: {} }
    });
  });
});

describe("tools/list", () => {
  it("con escritura: las tools de developer del catálogo, y ninguna que atestigüe o consienta", async () => {
    const catalogo = await catalogoVivo();
    const esperadas = catalogo
      .filter((t) => t.roles.includes("developer"))
      .map((t) => t.nombre)
      .sort();
    const nombres = (await listar(escritura)).map((t) => t.name).sort();

    expect(nombres).toEqual(esperadas);
    expect(nombres).toContain("post_developer_projects");
    for (const nunca of [
      "post_certifier_stages_by_id_certify",
      "post_notary_dossiers_by_id_sign",
      "post_investor_invitations_by_id_accept",
      "get_notary_dossiers_pending"
    ]) {
      expect(nombres).not.toContain(nunca);
    }
  });

  it("con lectura: solo las de lectura, todas readOnly", async () => {
    const tools = await listar(lectura);
    expect(tools.length).toBeGreaterThan(20);
    for (const t of tools) expect(t.annotations).toMatchObject(ANOTACIONES_POR_CLASE.lectura);
    expect(tools.map((t) => t.name)).not.toContain("post_developer_projects");
  });

  it("el buyer ve las lecturas de su rol y ni una mutación (P6)", async () => {
    const catalogo = await catalogoVivo();
    const esperadas = catalogo
      .filter((t) => t.roles.includes("buyer") && t.clase === "lectura")
      .map((t) => t.nombre)
      .sort();
    const tools = await listar(comprador);

    expect(tools.map((t) => t.name).sort()).toEqual(esperadas);
    expect(esperadas).toContain("get_investor_units");
    for (const t of tools) {
      expect(t.name).toMatch(/^get_/);
      expect(t.name).not.toMatch(/^get_(developer|certifier|notary)_/);
      expect(t.annotations).toMatchObject(ANOTACIONES_POR_CLASE.lectura);
    }
  });

  it("toolVisible cruza el alcance con la clase y el rol con los de la ruta", () => {
    const tool = { clase: "libre", roles: ["developer", "admin"] } as unknown as ToolDelCatalogo;
    expect(toolVisible(tool, "developer", "escritura")).toBe(true);
    expect(toolVisible(tool, "developer", "lectura")).toBe(false);
    expect(toolVisible(tool, "notary", "escritura")).toBe(false);
  });

  it("el catálogo se arma una vez por proceso", async () => {
    expect(catalogoVivo()).toBe(catalogoVivo());
    expect(await catalogoVivo()).not.toHaveLength(0);
  });
});

describe("tools/call, por loopback", () => {
  it("una lectura con parámetro de path vuelve como la ve el agente (R6), en el idioma pedido", async () => {
    const en = await llamar(escritura, "get_developer_projects_by_id", { id: projectId });
    expect(en.isError).toBe(false);
    expect(en.contenido).toMatchObject({ id: projectId, slug: FIXTURES.proyecto.slug });
    expect((en.contenido as { createdAtFormatted: string }).createdAtFormatted).toMatch(
      /[A-Z][a-z]{2} /
    );

    const es = await llamar(
      escritura,
      "get_developer_projects_by_id",
      { id: projectId },
      { "Accept-Language": "es-AR,es;q=0.9" }
    );
    expect((es.contenido as { createdAtFormatted: string }).createdAtFormatted).not.toBe(
      (en.contenido as { createdAtFormatted: string }).createdAtFormatted
    );
  });

  it("un rechazo de la API es un error de la tool, con el status y el mensaje de la API", async () => {
    const res = await llamar(escritura, "get_developer_projects_by_id", { id: createId() });
    expect(res.isError).toBe(true);
    expect(res.contenido).toMatchObject({ status: 403, message: expect.any(String) });
  });

  it("el alta con la misma idempotencyKey no crea dos veces, y el audit dice agente", async () => {
    const body = {
      name: "Torre por MCP",
      slug: `torre-mcp-${createId()}`,
      latitude: -34.6,
      longitude: -58.4
    };
    const idempotencyKey = `mcp-${createId()}`;
    const primera = await llamar(escritura, "post_developer_projects", { body, idempotencyKey });
    const segunda = await llamar(escritura, "post_developer_projects", { body, idempotencyKey });

    expect(primera.isError).toBe(false);
    const id = (primera.contenido as { id: string }).id;
    expect((segunda.contenido as { id: string }).id).toBe(id);
    const creados = await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", body.slug)
      .execute();
    expect(creados).toHaveLength(1);
    const fila = await db
      .selectFrom("AuditLog")
      .select("canal")
      .where("entityId", "=", id)
      .executeTakeFirstOrThrow();
    expect(fila.canal).toBe("agente");
  });

  it("una respuesta sin cuerpo (204) vuelve como null", async () => {
    const devId = (
      await db
        .selectFrom("User")
        .select("id")
        .where("email", "=", FIXTURES.activo.email)
        .executeTakeFirstOrThrow()
    ).id;
    const id = createId();
    await db
      .insertInto("Notification")
      .values({
        id,
        userId: devId,
        category: "stage",
        titleKey: "notifications.stage.completed",
        paramsJson: "{}",
        unitId: null,
        readAt: null,
        createdAt: new Date()
      })
      .execute();

    const res = await llamar(escritura, "patch_notifications_by_id_read", { id });
    expect(res).toEqual({ isError: false, contenido: null });
  });

  it("el buyer lee lo suyo, con los guards de siempre", async () => {
    const unidades = await llamar(comprador, "get_investor_units", {});
    expect(unidades.isError).toBe(false);
    const ajeno = await llamar(comprador, "get_investor_units_by_id", { id: createId() });
    expect(ajeno.isError).toBe(true);
  });

  it.each([
    ["uno de lectura, una que muta", () => lectura, "post_developer_projects"],
    [
      "uno de buyer, una de su propio rol",
      () => comprador,
      "post_investor_favorites_by_project_id"
    ],
    ["uno de buyer, una de developer", () => comprador, "get_developer_projects"]
  ])(
    "un token no encuentra lo que no ve, aunque lo pida por nombre: %s",
    async (_cual, token, name) => {
      const res = await rpc(token(), "tools/call", { name, arguments: { body: {} } });
      const { result, error } = mensaje(res.text);
      expect(error ?? result).toBeDefined();
      expect(JSON.stringify(error ?? result)).toMatch(/not found/i);
    }
  );
});

describe("pedidoDeTool", () => {
  const quien = {
    authorization: "Bearer pnx_x",
    idioma: "en-US" as const,
    origen: "http://127.0.0.1:1"
  };
  const tool = {
    metodo: "GET",
    path: "/api/v1/projects/{id}/stages",
    parametros: [
      { nombre: "id", en: "path", clave: "id" },
      { nombre: "status", en: "query", clave: "status" },
      { nombre: "city", en: "query", clave: "city" },
      { nombre: "idempotencyKey", en: "header", clave: "Idempotency-Key" }
    ]
  } as unknown as ToolDelCatalogo;

  it("pone cada parámetro donde va y saltea los que no vinieron", () => {
    const { url, init } = pedidoDeTool(
      tool,
      { id: "a/b", status: "active", idempotencyKey: "k1" },
      quien
    );
    expect(url).toBe("http://127.0.0.1:1/api/v1/projects/a%2Fb/stages?status=active");
    expect(init).toEqual({
      method: "GET",
      headers: {
        authorization: "Bearer pnx_x",
        "accept-language": "en-US",
        "Idempotency-Key": "k1"
      }
    });
  });

  it("sin query no deja un ? suelto, y el body va como JSON", () => {
    const { url, init } = pedidoDeTool(tool, { id: "x", body: { a: 1 } }, quien);
    expect(url).toBe("http://127.0.0.1:1/api/v1/projects/x/stages");
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toMatchObject({ "content-type": "application/json" });
  });
});

it("reportarErrorDeMcp deja rastro de lo que el SDK contesta con un 500", () => {
  const consola = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new Error("x");
  reportarErrorDeMcp(error);
  expect(consola).toHaveBeenCalledWith("[mcp]", error);
});
