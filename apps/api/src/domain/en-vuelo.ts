/**
 * Los anclajes que este proceso está mandando o tiene esperando turno en la cola de envíos. Un reclamo
 * vencido en la base dice que nadie lo tocó hace rato, no que se abandonó: la cola puede tardar más que
 * el vencimiento, y mandarlo de nuevo acuña dos hilos o ancla dos veces (SPEC-804, EFF-COLA).
 *
 * En memoria a propósito: si el proceso muere, su cola muere con él y el vencimiento vuelve a decidir.
 * Vale para una sola instancia, igual que la cola.
 */
const eventos = new Set<string>();

export const estaEnVuelo = (eventId: string) => eventos.has(eventId);

export const losQueEstanEnVuelo = (): string[] => [...eventos];

/** Marca desde ya, en el mismo turno: entre preguntar `estaEnVuelo` y llamar acá no entra nadie. */
export async function enVuelo<T>(
  eventIds: readonly string[],
  trabajo: () => Promise<T>
): Promise<T> {
  for (const id of eventIds) eventos.add(id);
  try {
    return await trabajo();
  } finally {
    for (const id of eventIds) eventos.delete(id);
  }
}
