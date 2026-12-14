import "dotenv/config";

import express, { type RequestHandler } from "express";
import helmet from "helmet";
import { Sentry } from "./instrumentation.js";
import { db } from "./lib/db.js";
import { statusDeError } from "./lib/error-status.js";
import { sql } from "./lib/kysely.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { dossierRateLimiter, loginRateLimiter, trustProxyHops } from "./middlewares/rateLimit.js";
import { entorno } from "./platform/config.js";
import { montarHttpApi } from "./platform/http-api.js";
import { montarRouter, routerRaiz } from "./platform/router.js";
import auditRoutes from "./routes/audit.routes.js";
import capitalRoutes from "./routes/capital.routes.js";
import certifierRoutes from "./routes/certifier.routes.js";
import contractsRoutes from "./routes/contracts.routes.js";
import developerRoutes from "./routes/developer.routes.js";
import developerComercialRoutes from "./routes/developer-comercial.routes.js";
import developerEvidenciaRoutes from "./routes/developer-evidencia.routes.js";
import evidenceRoutes from "./routes/evidence.routes.js";
import investorRoutes from "./routes/investor.routes.js";
import projectCoverRoutes from "./routes/project-cover.routes.js";
import projectsRoutes from "./routes/projects.routes.js";
import projectsObraRoutes from "./routes/projects-obra.routes.js";
import publicRoutes from "./routes/public.routes.js";
import stagesRoutes from "./routes/stages.routes.js";

const app = express();

app.set("trust proxy", trustProxyHops());

app.use(helmet());

app.disable("x-powered-by");

// Antes que CORS y que `express.json()`: `/mcp` no le responde a un navegador y el SDK lee su body.
// Apagado sigue al 404, y el SDK de MCP con el generador del OpenAPI no se carga hasta el primer pedido.
const mcp: RequestHandler = async (req, res, next) => {
  if (!entorno().MCP_HABILITADO) return next();
  const { routerDeMcp } = await import("./platform/mcp.js");
  return routerDeMcp(req, res, next);
};
app.use("/mcp", mcp);

const origenesPermitidos = entorno().WEB_ORIGIN;

// Con nombre: es el que lleva el span del middleware en Tempo.
const cors: RequestHandler = (req, res, next) => {
  const origen = req.headers.origin;

  if (origen && origenesPermitidos.includes(origen)) {
    // nosemgrep: javascript.express.security.cors-misconfiguration.cors-misconfiguration
    res.setHeader("Access-Control-Allow-Origin", origen);
    res.setHeader("Vary", "Origin");
    // `curl` no hace preflight: un método que falte acá solo falla en el navegador.
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    // Los tres de traza los manda Sentry desde la web para que OTel continúe la misma traza, y
    // `Idempotency-Key` va en las altas (SPEC-701 R3): si falta uno, el preflight falla y la web no
    // puede llamar a la API.
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization,Content-Type,Idempotency-Key,traceparent,sentry-trace,baggage"
    );
    res.setHeader("Access-Control-Max-Age", "86400");
  }

  if (req.method === "OPTIONS") return res.sendStatus(204);

  return next();
};

app.use(cors);

// El login lo sirve el HttpApi: su limitador va delante, como iba delante del procedimiento.
app.post("/api/v1/auth/login", loginRateLimiter());

// El link público se lee sin sesión: el límite va en su path, delante del HttpApi que lo sirve
// (SPEC-211, E4).
const limitador = dossierRateLimiter();
const limiteDelLinkPublico: RequestHandler = (req, res, next) => limitador(req, res, next);
app.use("/api/v1/public/dossier", limiteDelLinkPublico);

// Antes del parser, que se comería el cuerpo, y por eso antes que oRPC y Express (E4, SPEC-803).
app.use(montarHttpApi());

app.use(express.json());

app.get("/health", async (_req, res) => {
  try {
    await sql`select 1`.execute(db);
    return res.json({ ok: true });
  } catch (error) {
    console.error("[health] la base no responde", error);
    return res.status(503).json({ ok: false, message: "Database unavailable" });
  }
});

// El orden es semántico: dos routers con el mismo prefijo comparten pipeline, y el test de guards lee esta tabla.
export const MONTAJE = [
  { prefijo: "/api/v1/projects", router: projectsRoutes },
  { prefijo: "/api/v1/projects", router: projectsObraRoutes },
  { prefijo: "/api/v1/stages", router: stagesRoutes },
  { prefijo: "/api/v1/evidence", router: evidenceRoutes },
  { prefijo: "/api/v1/contracts", router: contractsRoutes },
  { prefijo: "/api/v1/audit-logs", router: auditRoutes },
  { prefijo: "/api/v1/public", router: publicRoutes },
  { prefijo: "/api/v1/investor", router: investorRoutes },
  { prefijo: "/api/v1/developer", router: developerRoutes },
  { prefijo: "/api/v1/developer", router: developerComercialRoutes },
  { prefijo: "/api/v1/developer", router: developerEvidenciaRoutes },
  { prefijo: "/api/v1/developer", router: capitalRoutes },
  { prefijo: "/api/v1/developer", router: projectCoverRoutes },
  { prefijo: "/api/v1/certifier", router: certifierRoutes }
] as const;

// La encuesta NPS también se responde sin sesión, con un token en el path (SPEC-503).
const limitadorDeEncuestas = dossierRateLimiter();
const limiteDeEncuestas: RequestHandler = (req, res, next) => limitadorDeEncuestas(req, res, next);
app.use("/api/v1/investor/surveys", limiteDeEncuestas);

// Antes que las rutas de Express: lo que el router oRPC no conoce sigue de largo (SPEC-607).
app.use(montarRouter(routerRaiz));

for (const { prefijo, router } of MONTAJE) {
  app.use(prefijo, router);
}

// Antes de `errorHandler`, para ver el error crudo; por eso la misma clasificación por status.
Sentry.setupExpressErrorHandler(app, {
  shouldHandleError: (err) => statusDeError(err) >= 500
});

const rutaInexistente: RequestHandler = (_req, res) => {
  res.status(404).json({ message: "Not found" });
};

app.use(rutaInexistente);

app.use(errorHandler);

export default app;
