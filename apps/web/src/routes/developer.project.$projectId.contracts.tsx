import type { UnitStatus } from '@plataforma/shared'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { AlertCircle, FileSignature, ShieldCheck, Wallet } from 'lucide-react'
import { disputaQueries, proyectoQueries } from '#/api/queries'
import { AbrirDisputa } from '#/components/AbrirDisputa'
import { ContratoFirmado } from '#/components/ContratoFirmado'
import { CronogramaDelContrato } from '#/components/CronogramaDelContrato'
import { CargandoOError } from '#/components/domain/CargandoOError'
import { HashChip } from '#/components/domain/HashChip'
import { StatCard } from '#/components/domain/StatCard'
import { StatusPill, type StatusTone } from '#/components/domain/StatusPill'
import { VerificationBadge } from '#/components/domain/VerificationBadge'
import { PanelLayout } from '#/components/PanelLayout'
import { RegistrarLiberacion } from '#/components/RegistrarLiberacion'
import { formatCurrency, formatCurrencyCompact, formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL, CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { cn } from '#/lib/cn'

export const Route = createFileRoute('/developer/project/$projectId/contracts')({
  loader: ({ context: { queryClient }, params: { projectId } }) => {
    void queryClient.prefetchQuery(proyectoQueries.detalleDelDeveloper(projectId))
    void queryClient.prefetchQuery(proyectoQueries.contratos(projectId))
    void queryClient.prefetchQuery(proyectoQueries.etapas(projectId))
    void queryClient.prefetchQuery(disputaQueries.abiertas(projectId))
  },
  component: ProjectContracts
})

const TONO: Record<UnitStatus, StatusTone> = {
  sold: 'verified',
  delivered: 'verified',
  reserved: 'pending',
  available: 'neutral'
}

function ProjectContracts() {
  const { projectId } = Route.useParams()
  const { t, locale } = useTranslation()
  const navigate = useNavigate()

  const { data: proyecto } = useQuery(proyectoQueries.detalleDelDeveloper(projectId))

  const { data: contratos, error } = useQuery(proyectoQueries.contratos(projectId))

  const { data: etapas, error: errorEtapas } = useQuery(proyectoQueries.etapas(projectId))

  const { data: disputas } = useQuery(disputaQueries.abiertas(projectId))

  const lista = contratos ?? []
  const total = lista.reduce((acc, c) => acc + c.totalMinorUnits, 0)
  const anclados = lista.filter((c) => c.txid !== null).length
  const moneda = lista[0]?.currency ?? 'USD'

  return (
    <PanelLayout
      title={t('developer.contracts.title')}
      context={proyecto ? proyecto.name : null}
      back={{
        label: t('nav.back'),
        onClick: () =>
          void navigate({
            to: '/developer/project/$projectId',
            params: { projectId }
          })
      }}
    >
      <section className="grid grid-cols-2 gap-s3 sm:grid-cols-4">
        <StatCard
          value={contratos ? String(lista.length) : t('panel.emptyValue')}
          label={t('developer.contracts.count')}
          icon={FileSignature}
          tone="entity"
        />
        <StatCard
          value={contratos ? formatCurrencyCompact(total, moneda, locale) : t('panel.emptyValue')}
          label={t('developer.contracts.total')}
          icon={Wallet}
          tone="financial"
        />
        <StatCard
          value={contratos ? String(anclados) : t('panel.emptyValue')}
          label={t('developer.contracts.anchored')}
          icon={ShieldCheck}
          tone="verification"
        />
        <StatCard
          value={
            disputas ? String(new Set(disputas.map((d) => d.stageId)).size) : t('panel.emptyValue')
          }
          label={t('developer.contracts.disputed')}
          icon={AlertCircle}
          tone="trend"
        />
      </section>

      <section className="flex flex-col gap-s3" data-testid="DEV-CONTRACTS-LIST-001">
        {!contratos ? (
          <CargandoOError error={error} />
        ) : lista.length ? (
          lista.map((c) => (
            <article key={c.id} className={cn('flex flex-col gap-s2', CARD_SHELL)}>
              <div className="flex items-start justify-between gap-s2">
                <div className="flex min-w-0 flex-col">
                  <h2 className="truncate text-h2 font-bold text-text-primary">{c.investorName}</h2>
                  <p className="truncate text-body-sm text-text-muted">
                    {t('developer.contracts.unitLine', {
                      unit: c.unitReference,
                      amount: formatCurrency(c.totalMinorUnits, c.currency, locale)
                    })}
                  </p>
                </div>
                <StatusPill tone={TONO[c.unitStatus]}>{t(`unitStatus.${c.unitStatus}`)}</StatusPill>
              </div>

              <p className="text-caption text-text-muted">
                {c.signedAt
                  ? t('developer.contracts.signedOn', { date: formatDate(c.signedAt, locale) })
                  : t('developer.contracts.unsigned')}
              </p>

              <div className="flex flex-wrap items-center gap-s2">
                <VerificationBadge
                  txid={c.txid}
                  verifiedLabel={t('developer.contracts.anchoredBadge')}
                  pendingLabel={t('developer.contracts.pendingBadge')}
                />
                {c.txid ? (
                  <HashChip
                    hash={c.txid}
                    label={t('developer.contracts.txidLabel')}
                    copyLabel={t('hash.copy')}
                    copiedLabel={t('hash.copied')}
                  />
                ) : null}
              </div>

              <ContratoFirmado projectId={projectId} contrato={c} />
              <CronogramaDelContrato
                schedule={c.schedule}
                totalMinorUnits={c.totalMinorUnits}
                currency={c.currency}
              />
              <RegistrarLiberacion projectId={projectId} contrato={c} etapas={etapas ?? []} />
            </article>
          ))
        ) : (
          <p className={CARD_SHELL_EMPTY}>{t('developer.contracts.empty')}</p>
        )}
      </section>

      {lista.length ? (
        <>
          <p className="text-body-sm text-text-muted">{t('contract.schedule.note')}</p>
          {etapas ? (
            <AbrirDisputa projectId={projectId} etapas={etapas} />
          ) : (
            <CargandoOError error={errorEtapas} />
          )}
        </>
      ) : null}
    </PanelLayout>
  )
}
