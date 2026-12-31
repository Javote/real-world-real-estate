import { firmantesDeLaEtapaSchema, type PoliticaVisible } from "@plataforma/shared";

/** La fila de `StagePolicy`, o sus columnas en `null` si la etapa no tiene: su hilo es v1 (D-112). */
interface FilaDePolitica {
  signers: string | null;
  deadline: number | null;
}

/** La política guardada de una etapa, como la muestran las lecturas (SPEC-902 G1-1). */
export function politicaVisible({ signers, deadline }: FilaDePolitica): PoliticaVisible | null {
  if (signers === null) return null;
  const { start, review, fallback } = firmantesDeLaEtapaSchema.parse(JSON.parse(signers));
  return {
    start: start ?? null,
    review: review ?? null,
    fallback: fallback ?? null,
    deadline: deadline ? new Date(deadline) : null
  };
}
