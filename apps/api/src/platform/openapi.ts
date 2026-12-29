import { OpenAPIGenerator } from "@orpc/openapi";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import {
  cuidParamSchema,
  EVIDENCE_MAX_FILES,
  hex64ParamSchema,
  IDEMPOTENCY_HEADER,
  IDEMPOTENCY_KEY_PATTERN,
  positiveIntParamSchema,
  projectCoverResultSchema,
  stageEvidenceUploadResultSchema,
  stageEvidenceUploadSchema
} from "@plataforma/shared";
import { contrato } from "@plataforma/shared/contract";
import { Api } from "@plataforma/shared/http-api";
import { OpenApi } from "effect/http-api";
import { type ZodType, z } from "zod";
import { createDocument } from "zod-openapi";
import { en } from "../lib/arrays.js";
import { orpc } from "../lib/orpc.js";
import { describeGuardEn, leerMontaje } from "../lib/route-inventory.js";
import { auditOrpcRouter } from "../routes/audit.routes.js";
import { capitalOrpcRouter } from "../routes/capital.routes.js";
import { certifierOrpcRouter } from "../routes/certifier.routes.js";
import { contractsOrpcRouter } from "../routes/contracts.routes.js";
import { developerOrpcRouter } from "../routes/developer.routes.js";
import { developerComercialOrpcRouter } from "../routes/developer-comercial.routes.js";
import { evidenceOrpcRouter } from "../routes/evidence.routes.js";
import { investorOrpcRouter } from "../routes/investor.routes.js";
import { projectsOrpcRouter } from "../routes/projects.routes.js";
import { projectsObraOrpcRouter } from "../routes/projects-obra.routes.js";
import { publicOrpcRouter } from "../routes/public.routes.js";
import { stagesOrpcRouter } from "../routes/stages.routes.js";
import { PREFIJO_API } from "./router.js";

type SchemaEntry = { body: ZodType; bodyContentType: string };

const REQUEST_SCHEMAS: Record<string, SchemaEntry> = {
  "POST /api/v1/developer/projects/:id/stages/:stageId/evidence": {
    body: stageEvidenceUploadSchema.extend({
      file: z.array(z.file()).min(1).max(EVIDENCE_MAX_FILES)
    }),
    bodyContentType: "multipart/form-data"
  },
  "PUT /api/v1/developer/projects/:id/cover": {
    body: z.object({ file: z.file() }),
    bodyContentType: "multipart/form-data"
  }
};

const RESPONSE_SCHEMAS: Record<string, ZodType> = {
  "POST /api/v1/developer/projects/:id/stages/:stageId/evidence": stageEvidenceUploadResultSchema,
  "PUT /api/v1/developer/projects/:id/cover": projectCoverResultSchema
};

const PARAMETRO_DE_IDEMPOTENCIA = {
  name: IDEMPOTENCY_HEADER,
  in: "header",
  required: false,
  description:
    "Retrying with the same key and the same body returns the first response (with " +
    "`Idempotent-Replayed: true`) instead of creating again. While the first request runs, 409 " +
    "`IDEMPOTENCY_IN_PROGRESS`; the same key with another route or body, 409 " +
    "`IDEMPOTENCY_KEY_REUSED`. An error response releases the key (SPEC-701 R3).",
  schema: { type: "string", pattern: IDEMPOTENCY_KEY_PATTERN }
};

const zodErrorSchema = z
  .object({
    formErrors: z.array(z.string()),
    fieldErrors: z.record(z.string(), z.array(z.string()))
  })
  .meta({ id: "ValidationError" });

// Las rutas que quedan en Express (A4 las muda) solo responden 200 o 201.
function codigoDeExito(handler: unknown): string {
  const codigos = [...String(handler).matchAll(/res\.status\((2\d\d)\)/g)].map((m) => m[1]);
  if (codigos.includes("201")) return "201";
  return codigos[0] ?? "200";
}

const PARAM_SCHEMAS: Record<string, ZodType> = {
  id: cuidParamSchema,
  projectId: cuidParamSchema,
  stageId: cuidParamSchema,
  contractId: cuidParamSchema,
  unitId: cuidParamSchema,
  bundleId: cuidParamSchema,
  fileHash: hex64ParamSchema,
  shareToken: hex64ParamSchema,
  stageNum: positiveIntParamSchema
};

function parametrosDePath(ruta: string): string[] {
  return [...ruta.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => en(m, 1));
}

function aPathOpenApi(ruta: string): string {
  return ruta.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

const ORPC_MIGRADAS = new Set([
  "GET /api/v1/public/projects/:id/cover",
  "GET /api/v1/audit-logs",
  "GET /api/v1/audit-logs/telemetry/reservation-to-escrow",
  "GET /api/v1/contracts/:contractId/releases",
  "GET /api/v1/stages/:id",
  "PATCH /api/v1/stages/:id",
  "PATCH /api/v1/stages/:id/state",
  "GET /api/v1/projects",
  "POST /api/v1/projects",
  "GET /api/v1/projects/:id",
  "PATCH /api/v1/projects/:id",
  "DELETE /api/v1/projects/:id",
  "GET /api/v1/projects/:id/members",
  "POST /api/v1/projects/:id/members",
  "GET /api/v1/projects/:id/documents",
  "GET /api/v1/projects/:id/building-schematic",
  "GET /api/v1/projects/:id/stages",
  "POST /api/v1/projects/:id/stages/:stageId/retry-anchor",
  "GET /api/v1/projects/:id/stages/:stageId",
  "GET /api/v1/evidence/:id",
  "GET /api/v1/evidence/:id/download",
  "PATCH /api/v1/evidence/:id",
  "POST /api/v1/evidence/reconcile",
  "POST /api/v1/evidence/:id/anchor",
  "DELETE /api/v1/evidence/:id",
  "GET /api/v1/evidence/:bundleId/proof/:fileHash",
  "GET /api/v1/evidence/:bundleId/files",
  "GET /api/v1/certifier/kpis",
  "GET /api/v1/certifier/assignments",
  "GET /api/v1/certifier/stages/:id",
  "POST /api/v1/certifier/stages/:id/certify",
  "POST /api/v1/certifier/stages/:id/observe",
  "GET /api/v1/certifier/certificates",
  "GET /api/v1/investor/audit-log",
  "GET /api/v1/investor/favorites",
  "POST /api/v1/investor/favorites/:projectId",
  "DELETE /api/v1/investor/favorites/:projectId",
  "GET /api/v1/investor/units",
  "GET /api/v1/investor/units/:id",
  "GET /api/v1/investor/units/:id/news",
  "GET /api/v1/investor/invitations/:id",
  "POST /api/v1/investor/invitations/:id/accept",
  "POST /api/v1/investor/invitations/:id/decline",
  "GET /api/v1/investor/contracts/:unitId",
  "GET /api/v1/developer/projects",
  "GET /api/v1/developer/projects/:id",
  "POST /api/v1/developer/projects",
  "GET /api/v1/developer/progress",
  "GET /api/v1/developer/documents",
  "GET /api/v1/developer/audit-log",
  "POST /api/v1/developer/documents",
  "GET /api/v1/developer/kpis",
  "GET /api/v1/developer/projects/:id/units",
  "POST /api/v1/developer/projects/:id/units",
  "PATCH /api/v1/developer/units/:id",
  "GET /api/v1/developer/units",
  "POST /api/v1/developer/projects/:id/invitations",
  "GET /api/v1/developer/projects/:id/contracts",
  "POST /api/v1/developer/contracts/:id/releases/:stageNum",
  "GET /api/v1/developer/capital/summary",
  "GET /api/v1/developer/capital/monthly",
  "GET /api/v1/developer/capital/by-project",
  "GET /api/v1/developer/investors"
]);

export async function buildOpenApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const { rutas, handlers } of leerMontaje()) {
    for (const [clave, guards] of rutas) {
      if (ORPC_MIGRADAS.has(clave)) continue;

      const partesClave = clave.split(" ");
      const metodo = en(partesClave, 0);
      const ruta = en(partesClave, 1);
      const params = parametrosDePath(ruta);
      const entrada = REQUEST_SCHEMAS[clave];
      const autenticado = guards.length > 0;
      const exito = codigoDeExito(handlers.get(clave));

      // Un param sin schema en `PARAM_SCHEMAS` rompe acá: sumarlo es parte de la ruta nueva.
      const requestParams =
        params.length > 0
          ? { path: z.object(Object.fromEntries(params.map((p) => [p, PARAM_SCHEMAS[p]!]))) }
          : undefined;

      const pathOpenApi = aPathOpenApi(ruta);
      paths[pathOpenApi] ??= {};
      paths[pathOpenApi][metodo.toLowerCase()] = {
        summary: clave,
        description: guards.map(describeGuardEn).join(" + "),
        ...(requestParams && { requestParams }),
        ...(entrada && {
          requestBody: {
            content: { [entrada.bodyContentType]: { schema: entrada.body } }
          }
        }),
        ...(autenticado && { security: [{ bearerAuth: [] }] }),
        responses: {
          [exito]: {
            description: "OK",
            ...(RESPONSE_SCHEMAS[clave] && {
              content: { "application/json": { schema: RESPONSE_SCHEMAS[clave] } }
            })
          },
          ...(entrada && {
            "400": {
              description: "Body or query failed schema validation",
              content: { "application/json": { schema: zodErrorSchema } }
            }
          }),
          ...(autenticado && {
            "401": { description: "No session or invalid token" },
            "403": { description: "Insufficient role or project membership" }
          })
        }
      };
    }
  }

  const generadorOrpc = new OpenAPIGenerator({
    schemaConverters: [new ZodToJsonSchemaConverter()]
  });

  const sumar = async (router: Parameters<typeof generadorOrpc.generate>[0], prefijo = "") => {
    const documento = await generadorOrpc.generate(router, {
      info: { title: "PropNexus API", version: "1.0.0" }
    });
    for (const [ruta, operaciones] of Object.entries(documento.paths!)) {
      paths[`${prefijo}${ruta}`] = operaciones as Record<string, unknown>;
    }
  };

  await sumar(orpc.prefix("/api/v1/public").router(publicOrpcRouter));
  await sumar(orpc.prefix("/api/v1/audit-logs").router(auditOrpcRouter));
  await sumar(orpc.prefix("/api/v1/contracts").router(contractsOrpcRouter));
  await sumar(orpc.prefix("/api/v1/stages").router(stagesOrpcRouter));
  await sumar(orpc.prefix("/api/v1/projects").router(projectsOrpcRouter));
  await sumar(orpc.prefix("/api/v1/projects").router(projectsObraOrpcRouter));
  await sumar(orpc.prefix("/api/v1/evidence").router(evidenceOrpcRouter));
  // Los módulos que ya implementan el contrato de `shared` (SPEC-607): el documento sale del contrato.
  await sumar(contrato, PREFIJO_API);
  await sumar(orpc.prefix("/api/v1/certifier").router(certifierOrpcRouter));
  await sumar(orpc.prefix("/api/v1/investor").router(investorOrpcRouter));
  await sumar(orpc.prefix("/api/v1/developer").router(developerOrpcRouter));
  await sumar(orpc.prefix("/api/v1/developer").router(developerComercialOrpcRouter));
  await sumar(orpc.prefix("/api/v1/developer").router(capitalOrpcRouter));

  // Los endpoints del HttpApi (E3): el documento sale del mismo `Api` que los sirve, y sus errores
  // son componentes con nombre (`#/components/schemas/…`).
  const documentoHttpApi = OpenApi.fromApi(Api);
  Object.assign(paths, documentoHttpApi.paths);

  for (const clave of leerMontaje().flatMap((m) => [...m.idempotentes])) {
    const [metodo, ruta] = clave.split(" ") as [string, string];
    const operacion = paths[aPathOpenApi(ruta)]![metodo.toLowerCase()] as {
      parameters?: unknown[];
    };
    operacion.parameters = [...(operacion.parameters ?? []), PARAMETRO_DE_IDEMPOTENCIA];
  }

  return createDocument({
    openapi: "3.1.0",
    info: {
      title: "PropNexus API",
      version: "1.0.0",
      description:
        "Generated from the mounted router (`pnpm --filter @plataforma/api docs:openapi`), " +
        "not maintained by hand — see apps/api/src/platform/openapi.ts. The success code " +
        "is read from the handler's actual `res.status(2xx)` (the creation code when the " +
        "handler has more than one, the idempotent case). Bodies, queries and 76 of the 85 " +
        "success responses are the real Zod schema, validated at runtime before responding — " +
        "the remaining 9 legitimately have no JSON body (`204 No Content` or a binary file)."
    },
    servers: [{ url: "http://localhost:8787", description: "Local (pnpm dev)" }],
    components: {
      schemas: documentoHttpApi.components.schemas,
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "opaque session token" }
      }
    },
    paths
  });
}
