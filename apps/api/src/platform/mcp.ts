import { toNodeHandler } from "@modelcontextprotocol/node";
import {
  type AuthInfo,
  type CallToolResult,
  createMcpHandler,
  fromJsonSchema,
  McpServer,
  validateOriginHeader
} from "@modelcontextprotocol/server";
import { trace } from "@opentelemetry/api";
import { type NextFunction, type Request, type Response, Router } from "express";
import rateLimit from "express-rate-limit";
import type { UserRole } from "../db/types.js";
import { rutasParaAgente } from "../lib/route-inventory.js";
import { sesionDesde } from "../middlewares/auth.js";
import { type AlcanceDeAgente, alcancePermite } from "./agente.js";
import {
  catalogoDeTools,
  type DocumentoOpenApi,
  resultadoDeTool,
  type ToolDelCatalogo
} from "./catalogo-de-tools.js";
import { entorno } from "./config.js";
import { buildOpenApiDocument } from "./openapi.js";
import type { IdiomaDeAgente } from "./respuesta-de-agente.js";

/** v1 es developer (SPEC-701 R8): otro rol con token no entra a `/mcp`, aunque su token sirva contra la API. */
export const ROLES_DE_V1: readonly UserRole[] = ["developer"];

export const SOLO_TOKENS_DE_AGENTE = "MCP requires an agent token (Bearer pnx_…)";
export const ROL_FUERA_DE_V1 = "MCP is only available to developers";

/** Lo que el factory sabe de quien llama: viaja en `AuthInfo.extra`, puesto por `autenticarAgente`. */
type Quien = {
  rol: UserRole;
  alcance: AlcanceDeAgente;
  authorization: string;
  idioma: IdiomaDeAgente;
  /** La API misma, por el puerto en el que entró este pedido: las tools llaman por loopback (R7). */
  origen: string;
};

let catalogo: Promise<ToolDelCatalogo[]> | undefined;

/** El catálogo sale del OpenAPI vivo una vez por proceso, en el primer pedido a `/mcp`. */
export function catalogoVivo(): Promise<ToolDelCatalogo[]> {
  catalogo ??= buildOpenApiDocument().then((documento) =>
    catalogoDeTools(documento as unknown as DocumentoOpenApi, rutasParaAgente())
  );
  return catalogo;
}

/** El mismo cruce que la API: el alcance contra la clase, y el rol contra los de la ruta. */
export function toolVisible(tool: ToolDelCatalogo, rol: UserRole, alcance: AlcanceDeAgente) {
  return alcancePermite(alcance, tool.clase) && tool.roles.includes(rol);
}

/** El pedido HTTP que hace la tool: `parametros` dice dónde va cada propiedad, el resto es `body`. */
export function pedidoDeTool(
  tool: ToolDelCatalogo,
  args: Record<string, unknown>,
  quien: Pick<Quien, "authorization" | "idioma" | "origen">
): { url: string; init: RequestInit } {
  let path = tool.path;
  const query = new URLSearchParams();
  const headers: Record<string, string> = {
    authorization: quien.authorization,
    "accept-language": quien.idioma
  };

  for (const { nombre, en, clave } of tool.parametros) {
    const valor = args[nombre];
    if (valor === undefined) continue;
    if (en === "path") path = path.replace(`{${clave}}`, encodeURIComponent(String(valor)));
    else if (en === "query") query.set(clave, String(valor));
    else headers[clave] = String(valor);
  }

  const init: RequestInit = { method: tool.metodo, headers };
  if (args.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(args.body);
  }

  const busqueda = query.size > 0 ? `?${query}` : "";
  return { url: `${quien.origen}${path}${busqueda}`, init };
}

const tracer = trace.getTracer("propnexus-api");

async function llamarTool(
  tool: ToolDelCatalogo,
  args: Record<string, unknown>,
  quien: Quien
): Promise<CallToolResult> {
  return tracer.startActiveSpan(`mcp.tool ${tool.nombre}`, async (span) => {
    try {
      const { url, init } = pedidoDeTool(tool, args, quien);
      const respuesta = await fetch(url, init);
      const cuerpo: unknown = await respuesta.json().catch(() => null);
      span.setAttribute("http.response.status_code", respuesta.status);
      const { esError, contenido } = resultadoDeTool(respuesta.status, cuerpo, quien.idioma);
      return {
        isError: esError,
        content: [{ type: "text" as const, text: JSON.stringify(contenido) }]
      };
    } finally {
      span.end();
    }
  });
}

/** Un servidor por pedido, con solo las tools que este token puede llamar: nada pasa de un usuario a otro. */
export function servidorPara(tools: readonly ToolDelCatalogo[], quien: Quien): McpServer {
  const servidor = new McpServer({ name: "propnexus", version: "1.0.0" });
  for (const tool of tools) {
    if (!toolVisible(tool, quien.rol, quien.alcance)) continue;
    servidor.registerTool(
      tool.nombre,
      {
        description: tool.descripcion,
        inputSchema: fromJsonSchema<Record<string, unknown>>(tool.entrada),
        annotations: tool.anotaciones
      },
      (args) => llamarTool(tool, args, quien)
    );
  }
  return servidor;
}

/** Lo que el SDK responde con un 500 sin pasar por `errorHandler`: sin esto no queda rastro. */
export function reportarErrorDeMcp(error: Error) {
  console.error("[mcp]", error);
}

const manejador = toNodeHandler(
  createMcpHandler(
    async ({ authInfo }) => servidorPara(await catalogoVivo(), authInfo!.extra as Quien),
    { onerror: reportarErrorDeMcp }
  ),
  { onerror: reportarErrorDeMcp }
);

const VENTANA_MS = 15 * 60 * 1000;

// `/mcp` no es para un navegador (O22): sin allowlist, todo `Origin` presente se rechaza.
function rechazarNavegador(req: Request, res: Response, next: NextFunction) {
  const origen = validateOriginHeader(req.headers.origin, []);
  if (!origen.ok) return res.status(403).json({ message: origen.message });
  return next();
}

async function autenticarAgente(req: Request, res: Response, next: NextFunction) {
  const sesion = await sesionDesde(req.headers.authorization);
  if ("rechazo" in sesion) return res.status(401).json({ message: sesion.rechazo });
  const { usuario, agente } = sesion;
  if (!agente) return res.status(401).json({ message: SOLO_TOKENS_DE_AGENTE });
  if (!ROLES_DE_V1.includes(usuario.role))
    return res.status(403).json({ message: ROL_FUERA_DE_V1 });

  req.sesion = sesion;
  const quien: Quien = {
    rol: usuario.role,
    alcance: agente.alcance,
    authorization: req.headers.authorization as string,
    idioma: req.acceptsLanguages("en", "es") === "es" ? "es-AR" : "en-US",
    origen: `http://127.0.0.1:${req.socket.localPort}`
  };
  const authInfo: AuthInfo = {
    token: quien.authorization.slice("Bearer ".length),
    clientId: agente.tokenId,
    scopes: [agente.alcance],
    extra: quien
  };
  Object.assign(req, { auth: authInfo });
  return next();
}

function servirMcp(req: Request, res: Response) {
  return manejador(req, res);
}

/**
 * `/mcp` (SPEC-701 R7): Streamable HTTP sin estado, solo con `MCP_HABILITADO`. Va antes que CORS y que
 * `express.json()`: no responde a un navegador y el SDK lee su propio body.
 */
export function rutaMcp(): Router {
  const limitador = rateLimit({
    windowMs: VENTANA_MS,
    limit: () => entorno().MCP_RATE_LIMIT_MAX,
    keyGenerator: (req) => (req.sesion as NonNullable<Request["sesion"]>).usuario.id,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many requests" }
  });

  function mcpHabilitado(_req: Request, _res: Response, next: NextFunction) {
    return next(entorno().MCP_HABILITADO ? undefined : "router");
  }
  function limitePorUsuario(req: Request, res: Response, next: NextFunction) {
    return limitador(req, res, next);
  }

  // Apagado, sale del router y sigue al 404 de la app.
  return Router().use(
    mcpHabilitado,
    rechazarNavegador,
    autenticarAgente,
    limitePorUsuario,
    servirMcp
  );
}
