export type ConteoDeDisputas = { projectId: string; disputes: number; releases: number };

/**
 * `disputeRate` (SPEC-502): disputas abiertas sobre liberaciones, decidido por el dueño el 2026-10-21.
 * Cuenta toda disputa, también la desestimada: el criterio mide cuánto se reclama. Sin liberaciones
 * no hay tasa (`null`), y puede pasar de 1 si se disputa más de lo que se liberó.
 */
export function tasaDeDisputas(conteos: readonly Omit<ConteoDeDisputas, "projectId">[]) {
  let disputes = 0;
  let releases = 0;
  for (const c of conteos) {
    disputes += c.disputes;
    releases += c.releases;
  }
  return { disputes, releases, rate: releases === 0 ? null : disputes / releases };
}
