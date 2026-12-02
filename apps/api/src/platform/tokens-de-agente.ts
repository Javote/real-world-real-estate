import type { UserRole } from "../db/types.js";
import { ALCANCES_DE_AGENTE, type AlcanceDeAgente } from "./agente.js";
import { auth, roles } from "./better-auth.js";

export type TokenVerificado = {
  userId: string;
  tokenId: string;
  nombre: string;
  alcance: AlcanceDeAgente;
};

/** Una clave tiene un solo alcance: el que se le dio al emitirla, en `permissions.agente`. */
export function alcanceDe(
  permisos: Record<string, string[]> | null | undefined
): AlcanceDeAgente | null {
  const [alcance, ...otros] = permisos?.agente ?? [];
  if (otros.length > 0) return null;
  return ALCANCES_DE_AGENTE.find((a) => a === alcance) ?? null;
}

/** Si el rol admite tokens de ese alcance: developer, los dos; buyer, `lectura`; el resto, ninguno. */
export function rolPermite(rol: UserRole, alcance: AlcanceDeAgente): boolean {
  return roles[rol].authorize({ agente: [alcance] }).success;
}

/**
 * La clave, contra su hash en `ApiKey`: vencida, revocada, inexistente o con permisos que no son un
 * alcance, es `null`. El 403 por alcance no es de acá: lo deciden `authorize` y `guardOrpc` con la
 * clase de la ruta.
 */
export async function verificarToken(clave: string): Promise<TokenVerificado | null> {
  const { valid, key } = await auth.api.verifyApiKey({ body: { key: clave } });
  if (!valid || !key) return null;

  const alcance = alcanceDe(key.permissions);
  if (!alcance) return null;

  return { userId: key.referenceId, tokenId: key.id, nombre: key.name as string, alcance };
}
