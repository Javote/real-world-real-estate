/** El orden y la criticidad van en el datum: con el hilo abierto ya no cambian. El nombre, sí. */
export const tocaLaIdentidad = (cambio: { sequenceOrder?: number; validationCritical?: boolean }) =>
  cambio.sequenceOrder !== undefined || cambio.validationCritical !== undefined;
