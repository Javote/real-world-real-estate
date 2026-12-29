import type { EnElCable, Esquemas } from '@plataforma/shared/http-api'
import type { TranslationKey } from '#/i18n/dictionary'

/** `null`: el hilo de la etapa es v1, que firma el operador y no tiene plazo. */
export type PoliticaDeLaEtapa = EnElCable<typeof Esquemas.PoliticaDeLaEtapa> | null

export type Conjunto = NonNullable<NonNullable<PoliticaDeLaEtapa>['review']>

/** Los pasos de una etapa y quién los firma. El respaldo cuenta solo si hay un plazo que vencer. */
export function pasosQueSeFirman(
  policy: PoliticaDeLaEtapa
): { paso: TranslationKey; conjunto: Conjunto | null }[] {
  return [
    { paso: 'stage.rules.start', conjunto: policy?.start ?? null },
    { paso: 'stage.rules.review', conjunto: policy?.review ?? null },
    ...(policy?.deadline
      ? [{ paso: 'stage.rules.fallback' as const, conjunto: policy.fallback }]
      : [])
  ]
}

/** Quién firma un paso: el operador si la etapa no configuró a nadie, o cuántas claves hacen falta. */
export function claveDelFirmante(
  conjunto: Conjunto | null
): [TranslationKey, Record<string, string>] {
  return conjunto
    ? [
        'stage.rules.keys',
        { threshold: String(conjunto.threshold), total: String(conjunto.keys.length) }
      ]
    : ['stage.rules.operator', {}]
}
