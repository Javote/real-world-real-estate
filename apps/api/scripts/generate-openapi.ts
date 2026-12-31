import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { esPuntoDeEntrada } from "../src/lib/punto-de-entrada.js";
import { buildOpenApiDocument } from "../src/platform/openapi.js";

// El vivo. El de `specs/evidencia-m3/2-api/` es la foto de M3 y no se regenera (D-103).
export const ARCHIVO_OPENAPI = path.join(
  import.meta.dirname,
  "..",
  "api-docs",
  "propnexus.openapi.json"
);

async function main() {
  const archivo = ARCHIVO_OPENAPI;
  mkdirSync(path.dirname(archivo), { recursive: true });
  writeFileSync(archivo, `${JSON.stringify(await buildOpenApiDocument(), null, 2)}\n`);
  console.log(`[docs:openapi] escrito ${archivo}`);
}

if (esPuntoDeEntrada(import.meta.url)) main();
