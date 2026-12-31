import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { updateUnitSchema } from "@plataforma/shared";
import { Esquemas } from "@plataforma/shared/http-api";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

// PLAN-2026-12-01-maquinas-de-estado M7: un `status` o un `state` se escribe por `transicionar`, que pone
// la máquina de `packages/shared/src/maquinas.ts` en el `WHERE` de la misma sentencia, o por una de
// las funciones de abajo, que la envuelven con una guarda que `transicionar` no expresa. Sumar un
// escritor es sumarlo acá, con su porqué.
const ESCRITORES = [
  // El único que escribe `Stage.state`: `canTransition` valida el par y el CAS fija el estado previo.
  "domain/stage-transition.ts · input.to",
  // Firmar y rechazar parten del `compiled` efectivo: el guardado, o un `rejected` cuyo hash cambió.
  "modules/dossier/queries.ts · MAQUINA_DOSSIER.firmar.hacia",
  "modules/dossier/queries.ts · MAQUINA_DOSSIER.rechazar.hacia",
  "platform/transicion.ts · evento.hacia",
  // La unidad se busca por el contrato del mismo lote, no por id; el `WHERE` lleva `vender.desde`.
  "routes/investor.routes.ts · MAQUINA_UNIDAD.vender.hacia"
];

const SRC = path.join(import.meta.dirname, "..", "src");

function archivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? archivos(path.join(dir, e.name))
      : e.name.endsWith(".ts")
        ? [path.join(dir, e.name)]
        : []
  );
}

/** El argumento de cada `.set(...)`, con los paréntesis balanceados. */
function argumentosDeSet(codigo: string): string[] {
  const argumentos: string[] = [];
  for (const m of codigo.matchAll(/\.set\(/g)) {
    let i = m.index + m[0].length;
    let profundidad = 1;
    while (profundidad > 0 && i < codigo.length) {
      if (codigo[i] === "(") profundidad++;
      if (codigo[i] === ")") profundidad--;
      i++;
    }
    argumentos.push(codigo.slice(m.index + m[0].length, i - 1));
  }
  return argumentos;
}

describe("un solo escritor por máquina (M7)", () => {
  it("todo `.set` con `status` o `state` es uno de los escritores declarados", () => {
    const encontrados = archivos(SRC).flatMap((archivo) =>
      argumentosDeSet(readFileSync(archivo, "utf-8")).flatMap((argumento) =>
        [...argumento.matchAll(/\b(?:status|state)\s*:\s*([^,\n}]+)/g)].map(
          ([, valor]) => `${path.relative(SRC, archivo)} · ${valor!.trim()}`
        )
      )
    );
    expect(encontrados.sort()).toEqual([...ESCRITORES].sort());
  });

  it("los PATCH que vuelcan su body en un `.set` no dejan pasar el estado", () => {
    expect(updateUnitSchema.safeParse({ status: "sold" }).success).toBe(false);
    const cambio = Schema.decodeUnknownSync(Esquemas.ActualizarEtapa)({
      name: "x",
      state: "Completed"
    });
    expect(cambio).not.toHaveProperty("state");
  });
});
