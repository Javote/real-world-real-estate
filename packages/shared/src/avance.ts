/** 100 % en puntos básicos: lo que suman los pesos de las etapas de un proyecto (D-112). */
export const TOTAL_WEIGHT_BPS = 10_000;

/** Cuánto antes del plazo de una etapa se avisa: 7 días (SPEC-902, decisión 11). */
export const AVISO_DEL_PLAZO_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * El avance de un proyecto, de 0 a 100: el peso de sus etapas completadas sobre el peso de todas
 * (D-112). Sin dependencias, para que la web lo importe por su propia entrada.
 */
export function avanceDeEtapas(etapas: readonly { state: string; weightBps: number }[]): number {
  const total = etapas.reduce((suma, e) => suma + e.weightBps, 0);
  if (total === 0) return 0;
  const hecho = etapas
    .filter((e) => e.state === "Completed")
    .reduce((suma, e) => suma + e.weightBps, 0);
  return Math.round((hecho / total) * 100);
}
