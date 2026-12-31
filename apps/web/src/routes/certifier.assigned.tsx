import { createFileRoute } from '@tanstack/react-router'
import { etapaQueries, proyectoQueries } from '#/api/queries'
import { AssignedStagesQueue } from '#/components/AssignedStagesQueue'
import { EtapasDeMisProyectos } from '#/components/EtapasDeMisProyectos'
import { PanelLayout } from '#/components/PanelLayout'
import { useTranslation } from '#/i18n/useTranslation'

export const Route = createFileRoute('/certifier/assigned')({
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(etapaQueries.asignadas())
    void queryClient.prefetchQuery(proyectoQueries.lista())
  },
  component: CertifierAssigned
})

function CertifierAssigned() {
  const { t } = useTranslation()

  return (
    <PanelLayout title={t('nav.certifier.assigned')} context={t('certifier.queue.context')}>
      <AssignedStagesQueue />
      <EtapasDeMisProyectos />
    </PanelLayout>
  )
}
