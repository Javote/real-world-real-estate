import type { DeveloperContract } from '#/api/types'
import { HashChip } from '#/components/domain/HashChip'
import { ProgressBar } from '#/components/domain/ProgressBar'
import { formatCurrency, formatPercent } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'

type Etapa = DeveloperContract['schedule'][number]

interface CronogramaDelContratoProps {
  schedule: readonly Etapa[]
  totalMinorUnits: number
  currency: string
}

/**
 * Cuánto le toca a cada etapa y qué se liberó (SPEC-902 G1-4). Lo liberado muestra su monto real, y el
 * previsto si es otro.
 */
export function CronogramaDelContrato({
  schedule,
  totalMinorUnits,
  currency
}: CronogramaDelContratoProps) {
  const { t, locale } = useTranslation()

  const liberadas = schedule.filter((e) => e.release !== null)
  const liberado = schedule.reduce((suma, e) => suma + (e.release?.amountMinorUnits ?? 0), 0)
  const avance = liberado / totalMinorUnits
  const resumen = t('contract.schedule.released', {
    released: String(liberadas.length),
    total: String(schedule.length)
  })
  const monto = (minorUnits: number) => formatCurrency(minorUnits, currency, locale)

  return (
    <div className="flex flex-col gap-s2" data-testid="CONTRACT-SCHEDULE">
      <p className="flex items-center justify-between gap-s2 text-body-sm text-text-muted">
        {resumen}
        <span className="font-bold text-text-primary">{formatPercent(avance, locale, 0)}</span>
      </p>
      <ProgressBar percent={avance * 100} label={resumen} />
      <ol
        // biome-ignore lint/a11y/noNoninteractiveTabindex: con diez etapas la lista se desplaza (captura 40), y sin foco propio el teclado no llega a las de abajo.
        tabIndex={0}
        aria-label={t('contract.schedule.label')}
        className="flex max-h-60 flex-col gap-s2 overflow-y-auto"
      >
        {schedule.map(({ stageNumber, amountMinorUnits, release }) => (
          <li
            key={stageNumber}
            className="flex items-center gap-s2 rounded-lg bg-surface-alt p-s3 text-body-sm"
          >
            <span className="w-16 shrink-0 text-text-muted">
              {t('contract.schedule.stage', { number: String(stageNumber) })}
            </span>
            <span className="flex flex-1 flex-col font-medium text-text-primary">
              {monto(release ? release.amountMinorUnits : amountMinorUnits)}
              {release && release.amountMinorUnits !== amountMinorUnits ? (
                <span className="text-caption font-normal text-text-muted">
                  {t('contract.schedule.planned', { amount: monto(amountMinorUnits) })}
                </span>
              ) : null}
            </span>
            {release?.txid ? (
              <HashChip
                hash={release.txid}
                copyLabel={t('hash.copy')}
                copiedLabel={t('hash.copied')}
              />
            ) : release ? (
              <span className="text-pending">{t('status.pending')}</span>
            ) : (
              <span className="text-text-muted">{t('contract.schedule.notReleased')}</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}
