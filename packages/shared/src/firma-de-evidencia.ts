// Sin dependencias: lo importan la web (que arma el challenge antes de pedir la firma) y la API (que
// lo vuelve a armar para verificarla). Cualquiera puede rehacerlo con los datos guardados (D-112).

/** La versión del mensaje: si cambia su forma, cambia esto, y las firmas viejas se leen con la suya. */
export const VERSION_DEL_MENSAJE = "propnexus/evidencia/v1";

/**
 * Lo que firma quien sube un lote: la etapa y el SHA-256 de cada archivo, en el orden en que se
 * mandan. El challenge de WebAuthn es el SHA-256 de este texto en UTF-8. Atarlo a la etapa impide
 * que la misma firma sirva para subir esos archivos a otra.
 */
export function mensajeDelLote(stageId: string, hashes: readonly string[]): string {
  return [VERSION_DEL_MENSAJE, stageId, ...hashes].join("\n");
}

/** El campo del multipart que lleva la aserción WebAuthn, como JSON. */
export const CAMPO_DE_LA_FIRMA = "signature";
