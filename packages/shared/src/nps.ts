import { z } from "zod";

// SPEC-503: una pregunta, un número del 0 al 10 y un comentario opcional. Se mide, no se inventa.

/** Lo que dispara el envío (D-104): la primera liberación de un contrato del investor. */
export const NPS_TRIGGER_EVENTS = ["FIRST_RELEASE"] as const;
export const npsTriggerEventSchema = z.enum(NPS_TRIGGER_EVENTS);
export type NpsTriggerEvent = z.infer<typeof npsTriggerEventSchema>;

/**
 * Por debajo de esta cantidad de respuestas el NPS se reporta con la advertencia de muestra chica
 * (regla 17): un "1 de 1 encuestados" es ruido, no señal.
 */
export const NPS_MINIMUM_RESPONSES = 30;
