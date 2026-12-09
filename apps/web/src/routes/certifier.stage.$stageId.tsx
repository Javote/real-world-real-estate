import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { AlertCircle, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { etapaQueries, invalidaciones, invalidar } from '#/api/queries'
import { DocumentCard } from '#/components/domain/DocumentCard'
import { Loading } from '#/components/domain/Loading'
import { ObserveStageModal } from '#/components/domain/ObserveStageModal'
import { PrimaryButton, SecondaryButton } from '#/components/domain/PrimaryButton'
import { StatusPill } from '#/components/domain/StatusPill'
import { PanelLayout } from '#/components/PanelLayout'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'

export const Route = createFileRoute('/certifier/stage/$stageId')({
  loader: ({ context: { queryClient }, params: { stageId } }) => {
    void queryClient.prefetchQuery(etapaQueries.delCertificador(stageId))
  },
  component: CertifyStage
})

function CertifyStage() {
  const { stageId } = Route.useParams()
  const { t, locale } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [observando, setObservando] = useState(false)

  const { data: stage } = useQuery(etapaQueries.delCertificador(stageId))

  const alTerminar = () => {
    invalidar(queryClient, invalidaciones.etapaCambiada())
    void navigate({ to: '/certifier' })
  }

  const certificar = useMutation({
    mutationFn: () => api.certifyStage(stageId),
    onSuccess: alTerminar
  })

  const observar = useMutation({
    mutationFn: (note: string) => api.observeStage(stageId, note),
    onSuccess: () => {
      setObservando(false)
      alTerminar()
    }
  })

  const sinEvidencia = (stage?.evidence.length ?? 0) === 0
  const yaCerrado = stage?.state === 'Completed'

  return (
    <PanelLayout
      title={t('certifier.stage.title')}
      context={stage ? `${stage.projectName} · ${stage.name}` : null}
    >
      <section className="flex flex-col gap-s4" data-testid="CER-STAGE-VIEW-001">
        {!stage ? (
          <Loading />
        ) : (
          <article className={cn('flex flex-col gap-s1', CARD_SHELL)}>
            <div className="flex items-start justify-between gap-s3">
              <span className="text-body-sm text-text-muted">
                {t('certifier.stage.number', { number: String(stage.sequenceOrder) })}
              </span>
              <StatusPill tone={yaCerrado ? 'verified' : 'pending'}>
                {yaCerrado ? t('status.certified') : t('status.pending')}
              </StatusPill>
            </div>
            <h2 className="text-h2 font-bold text-text-primary">{stage.name}</h2>
          </article>
        )}

        {stage ? (
          <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
            <h3 className="text-body font-bold text-text-primary">
              {t('certifier.stage.evidenceTitle')}
            </h3>

            {sinEvidencia ? (
              <p className="py-s4 text-center text-body-sm text-text-muted">
                {t('certifier.stage.noEvidence')}
              </p>
            ) : (
              <ul className="flex flex-col gap-s2">
                {stage?.evidence.map((e) => (
                  <li key={e.id}>
                    <DocumentCard
                      filename={e.originalFilename}
                      uploadedAtLabel={formatDate(String(e.uploadedAt), locale)}
                      format={e.category}
                      sha256={e.sha256Hash}
                      txid={null}
                      showHash
                      labels={{
                        verified: t('status.verified'),
                        pending: t('status.pending'),
                        view: t('document.view'),
                        download: t('document.download'),
                        copy: t('hash.copy'),
                        copied: t('hash.copied'),
                        hashLabel: t('hash.label')
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </article>
        ) : null}
      </section>

      {stage && !yaCerrado ? (
        <div className="flex gap-s3">
          <SecondaryButton
            className="flex-1"
            onClick={() => setObservando(true)}
            disabled={observar.isPending || certificar.isPending}
          >
            <AlertCircle className="size-icon-inline" aria-hidden="true" />
            {t('certifier.stage.observe')}
          </SecondaryButton>

          <PrimaryButton
            className="flex-1"
            testId="CER-CERTIFY-001"
            onClick={() => certificar.mutate()}
            disabled={sinEvidencia || certificar.isPending}
          >
            <ShieldCheck className="size-icon-inline" aria-hidden="true" />
            {certificar.isPending ? t('certifier.stage.certifying') : t('certifier.stage.certify')}
          </PrimaryButton>
        </div>
      ) : null}

      {certificar.isError ? (
        <p className="text-body-sm text-danger">
          {t(
            claveDeError(certificar.error, {
              porCodigo: {
                STAGE_THREAD_BEHIND: 'stage.error.STAGE_THREAD_BEHIND',
                STAGE_POLICY_DEADLINE_NOT_REACHED: 'stage.error.STAGE_POLICY_DEADLINE_NOT_REACHED'
              },
              generica: 'certifier.stage.error'
            })
          )}
        </p>
      ) : null}

      <div data-testid="CER-OBSERVE-001">
        <ObserveStageModal
          open={observando}
          onClose={() => setObservando(false)}
          onSubmit={(note) => observar.mutate(note)}
          submitting={observar.isPending}
          labels={{
            title: t('certifier.observe.title'),
            helper: t('certifier.observe.helper'),
            noteLabel: t('certifier.observe.noteLabel'),
            notePlaceholder: t('certifier.observe.notePlaceholder'),
            cancel: t('common.cancel'),
            send: t('certifier.observe.send'),
            sending: t('certifier.observe.sending')
          }}
        />
      </div>
    </PanelLayout>
  )
}
