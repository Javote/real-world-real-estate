import type { SignerSet } from '@plataforma/shared'
import { HashChip } from '#/components/domain/HashChip'
import { formatDateTime, formatPercent } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'
import { claveDelFirmante, type PoliticaDeLaEtapa, pasosQueSeFirman } from '#/lib/reglasDeLaEtapa'

interface ReglasDeLaEtapaProps {
  weightBps: number
  policy: PoliticaDeLaEtapa
}

/** Cuánto pesa la etapa, hasta cuándo y qué claves firman cada paso (SPEC-902 G1-1). */
export function ReglasDeLaEtapa({ weightBps, policy }: ReglasDeLaEtapaProps) {
  const { t, locale } = useTranslation()

  const firman = pasosQueSeFirman(policy)

  return (
    <article className={cn('flex flex-col gap-s3', CARD_SHELL)} data-testid="STAGE-RULES">
      <h2 className="text-body font-bold text-text-primary">{t('stage.rules.title')}</h2>
      <dl className="flex flex-col gap-s3">
        <Regla nombre={t('stage.rules.weight')}>
          {formatPercent(weightBps / 10_000, locale, 2)}
        </Regla>
        <Regla nombre={t('stage.rules.deadline')}>
          {policy?.deadline
            ? formatDateTime(String(policy.deadline), locale)
            : t('stage.rules.noDeadline')}
        </Regla>
        {firman.map(({ paso, conjunto }) => (
          <Regla key={paso} nombre={t(paso)}>
            <Firmantes conjunto={conjunto} />
          </Regla>
        ))}
        <Regla nombre={t('stage.rules.contract')}>{policy ? 'v2' : 'v1'}</Regla>
      </dl>
      {firman.some(({ conjunto }) => conjunto) ? (
        <p className="text-caption text-text-muted">{t('stage.rules.operatorAlways')}</p>
      ) : null}
    </article>
  )
}

function Regla({ nombre, children }: { nombre: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-s1">
      <dt className="text-caption text-text-muted">{nombre}</dt>
      <dd className="text-body-sm font-medium text-text-primary">{children}</dd>
    </div>
  )
}

function Firmantes({ conjunto }: { conjunto: SignerSet | null }) {
  const { t } = useTranslation()
  return (
    <span className="flex flex-wrap items-center gap-s2">
      {t(...claveDelFirmante(conjunto))}
      {conjunto?.keys.map((clave) => (
        <HashChip
          key={clave}
          hash={clave}
          copyLabel={t('hash.copy')}
          copiedLabel={t('hash.copied')}
        />
      ))}
    </span>
  )
}
