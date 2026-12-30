import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { ApiError } from '#/api/port'
import { contratoQueries, unidadQueries } from '#/api/queries'
import { AbrirDisputa } from '#/components/AbrirDisputa'
import { ConfirmarContrato } from '#/components/ConfirmarContrato'
import { CronogramaDelContrato } from '#/components/CronogramaDelContrato'
import { CargandoOError } from '#/components/domain/CargandoOError'
import type { ReleaseRecord } from '#/components/domain/ReleaseProofList'
import { ReleaseProofList } from '#/components/domain/ReleaseProofList'
import { TxidModal } from '#/components/domain/TxidModal'
import { PanelLayout } from '#/components/PanelLayout'
import { formatCurrency, formatDate, formatDateTime } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'
import { etiquetasDeTxid } from '#/lib/etiquetas'
import { reintentarSiNoEsAusencia } from '#/lib/investor'

export const Route = createFileRoute('/investor/unit/$unitId/contract')({
  loader: ({ context: { queryClient }, params: { unitId } }) => {
    void queryClient.prefetchQuery(unidadQueries.detalle(unitId))
    void queryClient.prefetchQuery(contratoQueries.deUnidad(unitId))
  },
  component: InvestorContract
})

function InvestorContract() {
  const { unitId } = Route.useParams()
  const { t, locale } = useTranslation()
  const navigate = useNavigate()
  const [txid, setTxid] = useState<ReleaseRecord | null>(null)

  const { data: unidad, error: errorUnidad } = useQuery({
    ...unidadQueries.detalle(unitId),
    retry: reintentarSiNoEsAusencia
  })

  const { data: contrato, error } = useQuery({
    ...contratoQueries.deUnidad(unitId),
    retry: reintentarSiNoEsAusencia
  })

  const { data: releases, error: errorReleases } = useQuery({
    ...contratoQueries.liberaciones(contrato?.id ?? ''),
    enabled: Boolean(contrato?.id)
  })

  if (error instanceof ApiError && error.status === 404) {
    return (
      <PanelLayout
        title={t('investor.contract.title')}
        back={{
          label: t('nav.back'),
          onClick: () => void navigate({ to: '/investor/unit/$unitId', params: { unitId } })
        }}
      >
        <p className="text-body text-text-muted" data-testid="INV-CONTRACT-VIEW-001">
          {t('investor.contract.missing')}
        </p>
      </PanelLayout>
    )
  }

  if (error instanceof ApiError && error.status === 403) {
    return (
      <PanelLayout title={t('investor.contract.title')}>
        <p data-testid="INV-CONTRACT-VIEW-001">{t('error.forbidden')}</p>
      </PanelLayout>
    )
  }

  return (
    <PanelLayout
      title={t('investor.contract.title')}
      context={unidad ? unidad.unitReference : null}
      back={{
        label: t('nav.back'),
        onClick: () => void navigate({ to: '/investor/unit/$unitId', params: { unitId } })
      }}
    >
      <section className="flex flex-col gap-s4" data-testid="INV-CONTRACT-VIEW-001">
        {contrato ? (
          <>
            <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
              <h2 className="text-label font-bold uppercase text-text-muted">
                {t('investor.contract.summary')}
              </h2>
              <dl className="flex flex-col gap-s3">
                <div className="flex justify-between gap-s2">
                  <dt className="text-body-sm text-text-muted">{t('investor.contract.total')}</dt>
                  <dd className="font-bold text-text-primary">
                    {formatCurrency(contrato.totalMinorUnits, contrato.currency, locale)}
                  </dd>
                </div>
                <div className="flex justify-between gap-s2">
                  <dt className="text-body-sm text-text-muted">
                    {t('investor.contract.signedAt')}
                  </dt>
                  <dd className="text-text-primary">
                    {contrato.signedAt
                      ? formatDate(String(contrato.signedAt), locale)
                      : t('investor.contract.unsigned')}
                  </dd>
                </div>
              </dl>
            </article>

            <article
              className={cn('flex flex-col gap-s3', CARD_SHELL)}
              data-testid="INV-CONTRACT-CONFIRM-003"
            >
              <h2 className="text-label font-bold uppercase text-text-muted">
                {t('contract.document.title')}
              </h2>
              {contrato.document ? (
                <ConfirmarContrato contrato={contrato} documento={contrato.document} />
              ) : (
                <p className="text-body-sm text-text-muted">
                  {t('investor.contract.document.missing')}
                </p>
              )}
            </article>

            <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
              <h2 className="text-label font-bold uppercase text-text-muted">
                {t('investor.contract.schedule')}
              </h2>
              <CronogramaDelContrato
                schedule={contrato.schedule}
                totalMinorUnits={contrato.totalMinorUnits}
                currency={contrato.currency}
              />
              <p className="text-body-sm text-text-muted">{t('contract.schedule.note')}</p>
            </article>

            <article className="flex flex-col gap-s3" data-testid="INV-RELEASES-LIST-002">
              <h2 className="text-label font-bold uppercase text-text-muted">
                {t('investor.contract.releases')}
              </h2>
              {!releases ? (
                <CargandoOError error={errorReleases} />
              ) : releases.length ? (
                <ReleaseProofList
                  releases={releases.map((r) => ({
                    stageNumber: r.stageNumber,
                    amountMinorUnits: r.amountMinorUnits,
                    currency: contrato.currency,
                    releasedAt: String(r.releasedAt),
                    txid: r.txid
                  }))}
                  onOpenTxid={(release) => setTxid(release)}
                  formatCurrency={(minor, currency) => formatCurrency(minor, currency, locale)}
                  formatDate={(iso) => formatDate(iso, locale)}
                  labels={{
                    stage: t('investor.contract.stage'),
                    pending: t('status.pending'),
                    copy: t('hash.copy'),
                    copied: t('hash.copied')
                  }}
                />
              ) : (
                <p className="text-body-sm text-text-muted">
                  {t('investor.contract.emptyReleases')}
                </p>
              )}
            </article>

            {unidad ? (
              <AbrirDisputa
                projectId={unidad.projectId}
                etapas={unidad.stages.map(({ stageId, name, sequenceOrder }) => ({
                  id: stageId,
                  name,
                  sequenceOrder
                }))}
              />
            ) : (
              <CargandoOError error={errorUnidad} />
            )}
          </>
        ) : (
          <CargandoOError error={error} />
        )}
      </section>

      {txid?.txid ? (
        <TxidModal
          open
          testId="INV-TXID-MODAL-001"
          onClose={() => setTxid(null)}
          label={`${t('investor.contract.stage')} ${txid.stageNumber}`}
          anchoredAt={txid.releasedAt}
          txid={txid.txid}
          formatDateTime={(iso) => formatDateTime(iso, locale)}
          labels={etiquetasDeTxid(t)}
        />
      ) : null}
    </PanelLayout>
  )
}
