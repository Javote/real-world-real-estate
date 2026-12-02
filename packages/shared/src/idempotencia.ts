// Este módulo no importa nada: el front lo usa y no carga Zod.

/**
 * El header de las altas (SPEC-701 R3): la misma clave con el mismo body devuelve la respuesta de la
 * primera vez, en vez de crear otra vez.
 */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";

/** Un UUID entra; lo que manda un agente, también, si son hasta 128 caracteres de este alfabeto. */
export const IDEMPOTENCY_KEY_PATTERN = "^[A-Za-z0-9._:-]{1,128}$";
const FORMA = new RegExp(IDEMPOTENCY_KEY_PATTERN);

export function esClaveDeIdempotencia(clave: string): boolean {
  return FORMA.test(clave);
}
