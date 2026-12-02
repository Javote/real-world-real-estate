import { beforeAll, describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "../scripts/generate-openapi.js";

// Zod valida cada elemento de un array y junta un error por cada uno que falla, sin cortar:
// 50.000 elementos inválidos en el body de 100 kB de `express.json()` son ~34 MB por pedido.
// Desde 4.6.6 (GHSA-mrhx-c7xc-m3w5) un array con `.max()` se rechaza por largo antes de
// mirar los elementos; sin tope, sigue igual. Toda entrada se lee del OpenAPI vivo, que
// cubre los inputs de oRPC, los path params y los schemas a mano de `REQUEST_SCHEMAS`.

type Schema = {
  $ref?: string;
  type?: string | string[];
  maxItems?: number;
  items?: Schema;
  prefixItems?: Schema[];
  properties?: Record<string, Schema>;
  additionalProperties?: Schema | boolean;
  oneOf?: Schema[];
  anyOf?: Schema[];
  allOf?: Schema[];
};
type Operacion = {
  parameters?: { name: string; schema?: Schema }[];
  requestBody?: { content?: Record<string, { schema?: Schema }> };
};
type Documento = {
  paths: Record<string, Record<string, Operacion>>;
  components?: { schemas?: Record<string, Schema> };
};

let documento: Documento;

beforeAll(async () => {
  documento = (await buildOpenApiDocument()) as unknown as Documento;
});

const esArray = (s: Schema) =>
  s.type === "array" || (Array.isArray(s.type) && s.type.includes("array"));

/** Cada array del schema con su ruta, resolviendo `$ref` y sin entrar dos veces al mismo. */
function arrays(
  raiz: Schema | undefined,
  ruta: string,
  doc: Documento,
  vistos = new Set<string>()
) {
  const salida: { ruta: string; maxItems: number | undefined }[] = [];
  const recorrer = (s: Schema | undefined, donde: string) => {
    if (!s) return;
    if (s.$ref) {
      if (vistos.has(s.$ref)) return;
      vistos.add(s.$ref);
      return recorrer(doc.components?.schemas?.[s.$ref.split("/").at(-1) ?? ""], donde);
    }
    if (esArray(s)) salida.push({ ruta: donde, maxItems: s.maxItems });
    for (const x of [...(s.oneOf ?? []), ...(s.anyOf ?? []), ...(s.allOf ?? [])])
      recorrer(x, donde);
    recorrer(s.items, `${donde}[]`);
    for (const [i, x] of (s.prefixItems ?? []).entries()) recorrer(x, `${donde}[${i}]`);
    for (const [nombre, x] of Object.entries(s.properties ?? {})) recorrer(x, `${donde}.${nombre}`);
    if (typeof s.additionalProperties === "object") recorrer(s.additionalProperties, `${donde}.*`);
  };
  recorrer(raiz, ruta);
  return salida;
}

function arraysDeEntrada(doc: Documento) {
  const salida: { ruta: string; maxItems: number | undefined }[] = [];
  for (const [path, operaciones] of Object.entries(doc.paths)) {
    for (const [metodo, op] of Object.entries(operaciones)) {
      const clave = `${metodo.toUpperCase()} ${path}`;
      for (const p of op.parameters ?? [])
        salida.push(...arrays(p.schema, `${clave} ${p.name}`, doc));
      for (const [tipo, { schema }] of Object.entries(op.requestBody?.content ?? {})) {
        salida.push(...arrays(schema, `${clave} (${tipo})`, doc));
      }
    }
  }
  return salida;
}

describe("toda lista que entra a la API tiene tope de largo", () => {
  it("ningún body ni parámetro acepta un array sin maxItems", () => {
    const sinTope = arraysDeEntrada(documento)
      .filter((a) => a.maxItems === undefined)
      .map((a) => a.ruta);
    expect(sinTope).toEqual([]);
  });

  it("el recorrido llega a los arrays de entrada: el de archivos de la evidencia, con su tope", () => {
    const deEvidencia = arraysDeEntrada(documento).filter((a) =>
      a.ruta.startsWith("POST /api/v1/developer/projects/{id}/stages/{stageId}/evidence")
    );
    expect(deEvidencia.length).toBeGreaterThan(0);
    expect(deEvidencia.every((a) => a.maxItems !== undefined)).toBe(true);
  });

  it("y marca uno sin tope, también anidado y detrás de una referencia", () => {
    const doc: Documento = {
      paths: {
        "/x": {
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      conTope: { type: "array", maxItems: 5, items: { type: "string" } },
                      ref: { $ref: "#/components/schemas/Lote" }
                    }
                  }
                }
              }
            }
          }
        }
      },
      components: {
        schemas: {
          Lote: {
            anyOf: [
              { type: "null" },
              { type: ["array", "null"], items: { $ref: "#/components/schemas/Lote" } }
            ]
          }
        }
      }
    };
    expect(
      arraysDeEntrada(doc)
        .filter((a) => a.maxItems === undefined)
        .map((a) => a.ruta)
    ).toEqual(["POST /x (application/json).ref"]);
  });
});
