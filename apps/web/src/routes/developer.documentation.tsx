import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { FileCheck2, FileClock, ShieldCheck } from 'lucide-react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { evidenciaQueries, invalidaciones, invalidar } from '#/api/queries'
import { DocumentCard } from '#/components/domain/DocumentCard'
import { Loading } from '#/components/domain/Loading'
import { PrimaryButton } from '#/components/domain/PrimaryButton'
import { StatCard } from '#/components/domain/StatCard'
import { PanelLayout } from '#/components/PanelLayout'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { etiquetasDeDocumento } from '#/lib/etiquetas'

export const Route = createFileRoute('/developer/documentation')({
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(evidenciaQueries.delDeveloper())
  },
  component: DeveloperDocumentation
})

function DeveloperDocumentation() {
  const { t, locale } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: documentos, error, isPending } = useQuery(evidenciaQueries.delDeveloper())

  const anclar = useMutation({
    mutationFn: (evidenceId: string) => api.anchorDocument(evidenceId),
    onSuccess: () => invalidar(queryClient, invalidaciones.documentoAnclado())
  })

  const verificados = documentos?.filter((d) => d.txid !== null) ?? []
  const pendientes = documentos?.filter((d) => d.txid === null) ?? []

  const etiquetas = etiquetasDeDocumento(t)

  return (
    <PanelLayout
      title={t('developer.docs.title')}
      context={
        documentos ? t('developer.docs.context', { count: String(documentos.length) }) : null
      }
      back={{
        label: t('nav.backToPanel'),
        onClick: () => void navigate({ to: '/developer' })
      }}
    >
      <section className="grid grid-cols-2 gap-s4">
        <StatCard
          value={documentos ? String(verificados.length) : t('panel.emptyValue')}
          label={t('developer.docs.verifiedLabel')}
          icon={FileCheck2}
          tone="verification"
        />
        <StatCard
          value={documentos ? String(pendientes.length) : t('panel.emptyValue')}
          label={t('developer.docs.pendingLabel')}
          icon={FileClock}
          tone="trend"
        />
      </section>

      {error && !documentos ? (
        <p role="alert" className={CARD_SHELL_EMPTY} data-testid="DEV-DOCS-LIST-001">
          {t(claveDeError(error))}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-s2" data-testid="DEV-DOCS-LIST-001">
            <h2 className="flex items-center gap-s2 text-h2 font-bold text-text-primary">
              <ShieldCheck className="size-icon-stat text-verified" aria-hidden="true" />
              {t('developer.docs.verifiedSection')}
            </h2>

            {isPending ? (
              <Loading />
            ) : verificados.length ? (
              verificados.map((d) => (
                <DocumentCard
                  key={d.id}
                  filename={d.filename}
                  uploadedAtLabel={formatDate(String(d.uploadedAt), locale)}
                  format={d.category}
                  sha256={d.sha256Hash}
                  txid={d.txid}
                  showHash
                  labels={etiquetas}
                />
              ))
            ) : (
              <p className={CARD_SHELL_EMPTY}>{t('developer.docs.emptyVerified')}</p>
            )}
          </section>

          <section className="flex flex-col gap-s2">
            <h2 className="text-h2 font-bold text-text-primary">
              {t('developer.docs.pendingSection')}
            </h2>

            {isPending ? (
              <Loading />
            ) : pendientes.length ? (
              pendientes.map((d) => (
                <div key={d.id} className="flex flex-col gap-s2">
                  <DocumentCard
                    filename={d.filename}
                    uploadedAtLabel={formatDate(String(d.uploadedAt), locale)}
                    format={d.category}
                    sha256={d.sha256Hash}
                    txid={null}
                    labels={etiquetas}
                  />
                  <PrimaryButton
                    onClick={() => anclar.mutate(d.id)}
                    disabled={anclar.isPending || !d.sha256Hash}
                    loading={anclar.isPending}
                    testId="DEV-DOC-ANCHOR-002"
                  >
                    {t('developer.docs.anchor')}
                  </PrimaryButton>
                </div>
              ))
            ) : (
              <p className={CARD_SHELL_EMPTY}>{t('developer.docs.emptyPending')}</p>
            )}
          </section>
        </>
      )}
    </PanelLayout>
  )
}
