import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ERROR_CODES,
  type ErrorCode,
  EVIDENCE_REJECTION_CODES,
  STAGE_TRANSITION_ERRORS
} from "@plataforma/shared";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
// Los errores de un módulo mudado los declara su grupo del HttpApi (E4).
const SHARED = join(import.meta.dirname, "..", "..", "..", "packages", "shared", "src");
const HTTP_API = join(SHARED, "http-api");

const fuentes = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? fuentes(join(dir, e.name))
      : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")
        ? [readFileSync(join(dir, e.name), "utf8")]
        : []
  );

const codigo = [...fuentes(SRC), ...fuentes(HTTP_API)].join("\n");
const todos = (re: RegExp) => [...codigo.matchAll(re)];

// `X: { status: N` en `.errors()`, `status: N, code: "X"` en el dominio y en `errorHandler`, y
// `errorDelGuard("Nombre", "X", N)` en el guard del HttpApi. Las claves `SQLITE_*` de `CONSTRAINT_ERRORS` son lo que entra, no lo que sale: se traducen a otro código.
const conStatus = [
  ...todos(/\b([A-Z][A-Z_]{3,}): \{\s*status: (\d{3})/g),
  ...todos(/status: (\d{3}),\s*code: "([A-Z][A-Z_]{3,})"/g).map((m) => [m[0], m[2], m[1]]),
  ...todos(/errorDelGuard\(\s*"\w+",\s*"([A-Z_]+)",\s*(\d{3})/g)
]
  .map(([, c, s]) => [c as string, Number(s)] as const)
  .filter(([c]) => !c.startsWith("SQLITE_"));

const enElCodigo = new Set([
  ...conStatus.map(([c]) => c),
  ...todos(/new ORPCError\("([A-Z_]+)"/g).map((m) => m[1] as string),
  ...todos(/errorDeclarado\(\s*"([A-Z_]+)"/g).map((m) => m[1] as string),
  ...todos(/new ERRORES\.([A-Z_]+)\(/g).map((m) => m[1] as string),
  ...todos(/code: "([A-Z][A-Z_]{3,})"/g).map((m) => m[1] as string),
  ...Object.values(STAGE_TRANSITION_ERRORS)
]);

// No está escrito en `src/`: lo pone oRPC cuando un procedimiento falla sin decir por qué.
const DE_AFUERA = new Set<string>(["INTERNAL_SERVER_ERROR"]);

// Viajan como rechazo de un archivo adentro de una respuesta, no como el error de la request.
const SOLO_RECHAZO_POR_ARCHIVO = new Set<string>(
  EVIDENCE_REJECTION_CODES.filter((c) => !(c in ERROR_CODES))
);

describe("ERROR_CODES es el inventario de lo que la API manda hoy (SPEC-613)", () => {
  it("ningún código del inventario es inventado", () => {
    const inventados = Object.keys(ERROR_CODES).filter(
      (c) => !enElCodigo.has(c) && !DE_AFUERA.has(c)
    );
    expect(inventados).toEqual([]);
  });

  it("ningún código que la API manda falta en el inventario", () => {
    const faltan = [...enElCodigo].filter(
      (c) => !(c in ERROR_CODES) && !SOLO_RECHAZO_POR_ARCHIVO.has(c)
    );
    expect(faltan).toEqual([]);
  });

  it("el status de cada código es el que declara la API", () => {
    const distintos = conStatus.filter(([c, s]) => ERROR_CODES[c as ErrorCode]?.status !== s);
    expect(distintos).toEqual([]);
  });

  it("encuentra lo que busca: el cruce no pasa en vacío", () => {
    // Baja con cada módulo que se muda: el HttpApi toma el status de `ERROR_CODES`, y no lo escribe.
    expect(conStatus.length).toBeGreaterThan(0);
    expect(enElCodigo.size).toBeGreaterThan(25);
  });
});
