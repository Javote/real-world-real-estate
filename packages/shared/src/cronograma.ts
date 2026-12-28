/**
 * Cuánto del contrato le toca a cada etapa: su peso sobre la suma de los pesos, en unidades mínimas
 * enteras. La última se queda con el redondeo, así los montos suman el total (SPEC-902, decisión 9).
 * Los pesos van en el orden de las etapas.
 */
export function montosPorEtapa(totalMinorUnits: number, pesos: readonly number[]): number[] {
  const suma = pesos.reduce((acumulado, peso) => acumulado + peso, 0);
  let resto = totalMinorUnits;

  return pesos.map((peso, i) => {
    const esLaUltima = i === pesos.length - 1;
    const monto = esLaUltima
      ? resto
      : suma === 0
        ? 0
        : Number((BigInt(totalMinorUnits) * BigInt(peso)) / BigInt(suma));
    resto -= monto;
    return monto;
  });
}
