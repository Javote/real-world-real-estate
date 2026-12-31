import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { auditoriaQueries } from '#/api/queries'
import { ListaDeEventos } from '#/components/ListaDeEventos'
import { PanelLayout } from '#/components/PanelLayout'
import { useTranslation } from '#/i18n/useTranslation'

export const Route = createFileRoute('/investor/audit-log')({
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(auditoriaQueries.propia())
  },
  component: InvestorAuditLog
})

function InvestorAuditLog() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data, error } = useQuery(auditoriaQueries.propia())

  return (
    <PanelLayout
      title={t('investor.audit.title')}
      context={t('investor.audit.context')}
      back={{ label: t('nav.back'), onClick: () => void navigate({ to: '/investor/profile' }) }}
    >
      <section className="flex flex-col gap-s3" data-testid="INV-AUDIT-LIST-001">
        <h2 className="sr-only">{t('investor.audit.context')}</h2>
        <ListaDeEventos
          eventos={data?.items}
          error={error}
          vacio={t('developer.audit.empty')}
          modalTestId="INV-AUDIT-VERIFY-002"
        />
      </section>
    </PanelLayout>
  )
}
