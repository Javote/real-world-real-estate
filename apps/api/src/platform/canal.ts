import { AsyncLocalStorage } from "node:async_hooks";
import type { AlcanceDeAgente } from "./agente.js";

/** El token de agente con que entró la request. El audit lo lee de acá: ningún handler lo pasa. */
export type TokenDeAgente = { tokenId: string; nombre: string; alcance: AlcanceDeAgente };

const almacen = new AsyncLocalStorage<TokenDeAgente>();

/** Corre `fn` (el resto de la request) con el token a la vista del audit; sin token, el canal es `web`. */
export function conAgente<T>(agente: TokenDeAgente | undefined, fn: () => T): T {
  return agente ? almacen.run(agente, fn) : fn();
}

export function agenteActual(): TokenDeAgente | undefined {
  return almacen.getStore();
}
