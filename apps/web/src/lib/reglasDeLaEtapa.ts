import type { PoliticaVisible, Serialized, SignerSet } from '@plataforma/shared'
import type { TranslationKey } from '#/i18n/dictionary'

/** `null`: el hilo de la etapa es v1, que firma el operador y no tiene plazo. */
export type PoliticaDeLaEtapa = PoliticaVisible | Serialized<PoliticaVisible> | null

/** Los pasos de una etapa y quién los firma. El respaldo cuenta solo si hay un plazo que vencer. */
export function pasosQueSeFirman(
  policy: PoliticaDeLaEtapa
): { paso: TranslationKey; conjunto: SignerSet | null }[] {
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
  conjunto: SignerSet | null
): [TranslationKey, Record<string, string>] {
  return conjunto
    ? [
        'stage.rules.keys',
        { threshold: String(conjunto.threshold), total: String(conjunto.keys.length) }
      ]
    : ['stage.rules.operator', {}]
}
