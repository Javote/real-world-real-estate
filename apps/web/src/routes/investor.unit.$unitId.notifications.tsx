import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useDeferredValue } from 'react'
import { notificacionQueries, unidadQueries } from '#/api/queries'
import { NotificationCard } from '#/components/domain/NotificationCard'
import { RutaCargando, RutaConError, RutaNoEncontrada } from '#/components/EstadosDeRuta'
import {
  BORDE_DE_CATEGORIA,
  FiltroDeNotificaciones,
  ICONO_DE_CATEGORIA
} from '#/components/FiltroDeNotificaciones'
import { PanelLayout } from '#/components/PanelLayout'
import { formatRelative } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { oNoEncontrado, PENDING_MS } from '#/lib/cargaDeRuta'
import { categoriaDeLaUrl, type NotifCategory } from '#/lib/categoriaDeNotificacion'
import { useAbrirNotificacion } from '#/lib/notificaciones'

function Marco({ children, context = null }: { children: ReactNode; context?: string | null }) {
  const { unitId } = Route.useParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <PanelLayout
      title={t('investor.unit.notifications')}
      context={context}
      back={{
        label: t('investor.unit.back'),
        onClick: () => void navigate({ to: '/investor/unit/$unitId', params: { unitId } })
      }}
    >
      {children}
    </PanelLayout>
  )
}

export const Route = createFileRoute('/investor/unit/$unitId/notifications')({
  validateSearch: categoriaDeLaUrl,
  loaderDeps: ({ search }) => ({ category: search.category ?? null }),
  loader: async ({ context: { queryClient }, params: { unitId }, deps }) => {
    await Promise.all([
      oNoEncontrado(queryClient.ensureQueryData(unidadQueries.detalle(unitId))),
      queryClient.ensureQueryData(notificacionQueries.deUnidad(unitId, deps.category))
    ])
  },
  pendingMs: PENDING_MS,
  pendingComponent: () => <RutaCargando Marco={Marco} testId="INV-NOTIF-UNIT-001" />,
  errorComponent: ({ error }) => (
    <RutaConError Marco={Marco} testId="INV-NOTIF-UNIT-001" error={error} />
  ),
  notFoundComponent: () => <RutaNoEncontrada Marco={Marco} testId="INV-NOTIF-UNIT-001" />,
  component: InvestorUnitNotifications
})

function InvestorUnitNotifications() {
  const { unitId } = Route.useParams()
  const { t, tDinamico, locale } = useTranslation()
  const navigate = useNavigate({ from: Route.fullPath })
  const filtro = Route.useSearch().category ?? null
  // Al filtrar queda a la vista la lista anterior, con `aria-busy`, mientras llega la nueva.
  const mostrado = useDeferredValue(filtro)

  const { data: unidad } = useSuspenseQuery(unidadQueries.detalle(unitId))
  const { data: notificaciones } = useSuspenseQuery(notificacionQueries.deUnidad(unitId, mostrado))

  const abrirNotificacion = useAbrirNotificacion()
  const filtrar = (categoria: NotifCategory | null) =>
    void navigate({ search: categoria ? { category: categoria } : {}, replace: true })

  const primeraSinLeer = notificaciones.find((n) => n.readAt === null)?.id

  return (
    <Marco context={t('investor.unit.notificationsContext', { unit: unidad.unitReference })}>
      <FiltroDeNotificaciones filtro={filtro} onFiltrar={filtrar} />

      <section
        className="flex flex-col gap-s3"
        data-testid="INV-NOTIF-UNIT-001"
        aria-busy={filtro !== mostrado}
      >
        {notificaciones.length ? (
          notificaciones.map((n) => (
            <NotificationCard
              key={n.id}
              icon={ICONO_DE_CATEGORIA[n.category]}
              title={tDinamico(n.titleKey, n.titleKey)}
              timestampLabel={formatRelative(n.createdAt, locale)}
              read={n.readAt !== null}
              readLabel={t('investor.notifications.read')}
              {...(n.id === primeraSinLeer ? { testId: 'INV-NOTIF-READ-002' } : {})}
              {...(mostrado ? { category: BORDE_DE_CATEGORIA[n.category] } : {})}
              onOpen={abrirNotificacion(n)}
            />
          ))
        ) : (
          <p className={CARD_SHELL_EMPTY}>{t('investor.notifications.empty')}</p>
        )}
      </section>
    </Marco>
  )
}
