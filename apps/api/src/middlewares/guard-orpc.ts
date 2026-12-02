import type { Guard, MetaDeProcedimiento } from "@plataforma/shared/contract";
import { ORPCError, os } from "../lib/orpc.js";
import { alcancePermite, FUERA_DEL_ALCANCE } from "../platform/agente.js";
import { conAgente, type TokenDeAgente } from "../platform/canal.js";
import type { Contexto } from "../platform/contexto.js";
import {
  autorizar,
  type LectorDeParam,
  sesionDesde,
  type Usuario,
  type Veredicto
} from "./auth.js";

// El guard tiene la misma forma que `authorize({ roles, acceso })` (D-088) y vive en el contrato.
export type { Guard, MetaDeProcedimiento };

/** Lo que el guard agrega al contexto para el handler. */
export type ContextoAutorizado = { usuario: Usuario | null; proyectoId: string | null };

// Para oRPC, path y body son los dos `input`, todavía sin validar: el guard corre antes que el schema.
const paramsDeInput =
  (input: unknown): LectorDeParam =>
  (param) => {
    const valor = (input as Record<string, unknown> | undefined)?.[param];
    if (typeof valor !== "string" || !valor) {
      return { ok: false, status: 400, message: `Missing or invalid "${param}"` };
    }
    return valor;
  };

function rechazar({ status, message }: Exclude<Veredicto, { ok: true }>): never {
  if (status === 403) throw new ORPCError("FORBIDDEN", { message });
  if (status === 404) throw new ORPCError("NOT_FOUND", { message });
  // 400: un param que falta en el input. El 500 de Express (un param de path mal declarado) acá no
  // existe: para oRPC el path también es input.
  throw new ORPCError("BAD_REQUEST", { message });
}

/**
 * `authenticate` + `authorize` para un procedimiento oRPC, leyendo el guard de su `meta`. Corre antes
 * de validar el input (SPEC-607 invariante 2): sin sesión es 401 aunque el body sea inválido, y un rol
 * sin permiso es 403 antes que un 400. Los mismos mensajes que Express.
 */
export const guardOrpc = os
  .$context<Contexto>()
  .$meta<MetaDeProcedimiento>({})
  .middleware(async ({ context, next, procedure }, input) => {
    const { autorizado, agente } = await aplicarGuard(procedure["~orpc"].meta, context, input);
    return conAgente(agente, () => next({ context: autorizado }));
  });

async function aplicarGuard(
  { guard, agente: clase }: MetaDeProcedimiento,
  context: Contexto,
  input: unknown
): Promise<{ autorizado: ContextoAutorizado; agente?: TokenDeAgente | undefined }> {
  if (!guard) {
    throw new ORPCError("INTERNAL_SERVER_ERROR", {
      message: "Route misconfiguration: procedure without guard"
    });
  }

  if ("sinSesion" in guard) return { autorizado: { usuario: null, proyectoId: null } };

  const sesion = await sesionDesde(context.authorization);
  if ("rechazo" in sesion) throw new ORPCError("UNAUTHORIZED", { message: sesion.rechazo });

  const { agente } = sesion;
  if (agente && !alcancePermite(agente.alcance, clase ?? "nunca")) {
    throw new ORPCError("FORBIDDEN", { message: FUERA_DEL_ALCANCE });
  }

  const { usuario, veredicto } = await autorizar(sesion, paramsDeInput(input), guard);
  if (!veredicto.ok) rechazar(veredicto);

  return { autorizado: { usuario, proyectoId: veredicto.proyectoId ?? null }, agente };
}
