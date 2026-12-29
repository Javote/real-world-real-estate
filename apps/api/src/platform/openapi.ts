import { OpenAPIGenerator } from "@orpc/openapi";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import { IDEMPOTENCY_HEADER, IDEMPOTENCY_KEY_PATTERN } from "@plataforma/shared";
import { Api } from "@plataforma/shared/http-api";
import { OpenApi } from "effect/http-api";
import { createDocument } from "zod-openapi";
import { orpc } from "../lib/orpc.js";
import { rutasIdempotentes } from "../lib/route-inventory.js";
import { capitalOrpcRouter } from "../routes/capital.routes.js";
import { contractsOrpcRouter } from "../routes/contracts.routes.js";
import { developerComercialOrpcRouter } from "../routes/developer-comercial.routes.js";
import { investorOrpcRouter } from "../routes/investor.routes.js";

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

function aPathOpenApi(ruta: string): string {
  return ruta.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

export async function buildOpenApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};

  const generadorOrpc = new OpenAPIGenerator({
    schemaConverters: [new ZodToJsonSchemaConverter()]
  });

  const sumar = async (router: Parameters<typeof generadorOrpc.generate>[0]) => {
    const documento = await generadorOrpc.generate(router, {
      info: { title: "PropNexus API", version: "1.0.0" }
    });
    for (const [ruta, operaciones] of Object.entries(documento.paths!)) {
      paths[ruta] = operaciones as Record<string, unknown>;
    }
  };

  await sumar(orpc.prefix("/api/v1/contracts").router(contractsOrpcRouter));
  await sumar(orpc.prefix("/api/v1/investor").router(investorOrpcRouter));
  await sumar(orpc.prefix("/api/v1/developer").router(developerComercialOrpcRouter));
  await sumar(orpc.prefix("/api/v1/developer").router(capitalOrpcRouter));

  // Los endpoints del HttpApi (E3): el documento sale del mismo `Api` que los sirve, y sus errores
  // son componentes con nombre (`#/components/schemas/…`).
  const documentoHttpApi = OpenApi.fromApi(Api);
  Object.assign(paths, documentoHttpApi.paths);

  for (const clave of rutasIdempotentes()) {
    const [metodo, ruta] = clave.split(" ") as [string, string];
    const operacion = paths[aPathOpenApi(ruta)]![metodo.toLowerCase()] as {
      parameters: unknown[];
    };
    operacion.parameters = [...operacion.parameters, PARAMETRO_DE_IDEMPOTENCIA];
  }

  return createDocument({
    openapi: "3.1.0",
    info: {
      title: "PropNexus API",
      version: "1.0.0",
      description:
        "Generated from the mounted router (`pnpm --filter @plataforma/api docs:openapi`), " +
        "not maintained by hand — see apps/api/src/platform/openapi.ts. Bodies, queries and " +
        "responses are the schemas the API validates against at runtime; a success response " +
        "without a JSON body is a `204 No Content` or a binary file."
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
