import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import { FileCheck2, FileText, ShieldCheck, Signature } from 'lucide-react'
import { type ReactNode, useDeferredValue } from 'react'
import { notificacionQueries, unidadQueries } from '#/api/queries'
import type { AuditCategory } from '#/components/domain/AuditEventCard'
import { CategoryChip } from '#/components/domain/Chips'
import { NotificationCard } from '#/components/domain/NotificationCard'
import { RutaCargando, RutaConError, RutaNoEncontrada } from '#/components/EstadosDeRuta'
import { PanelLayout } from '#/components/PanelLayout'
import { formatRelative } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { oNoEncontrado, PENDING_MS } from '#/lib/cargaDeRuta'
import { useAbrirNotificacion } from '#/lib/notificaciones'

const CATEGORIAS = ['stage', 'document', 'release', 'signature', 'certificate'] as const
type NotifCategory = (typeof CATEGORIAS)[number]

const ICONO: Record<NotifCategory, LucideIcon> = {
  stage: ShieldCheck,
  document: FileText,
  release: FileCheck2,
  signature: Signature,
  certificate: ShieldCheck
}

const BORDE: Record<NotifCategory, AuditCategory> = {
  stage: 'etapa',
  document: 'documento',
  release: 'liberacion',
  signature: 'firma',
  certificate: 'certificador'
}

type Busqueda = { category?: NotifCategory }

function parseSearch(raw: Record<string, unknown>): Busqueda {
  const categoria = CATEGORIAS.find((c) => c === raw.category)
  return categoria ? { category: categoria } : {}
}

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
  validateSearch: (raw: Record<string, unknown>) => parseSearch(raw),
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
      <div className="-mx-s4 flex gap-s2 overflow-x-auto px-s4 pb-s1">
        <CategoryChip selected={filtro === null} onSelect={() => filtrar(null)}>
          {t('developer.audit.all')}
        </CategoryChip>
        {CATEGORIAS.map((c) => (
          <CategoryChip key={c} selected={filtro === c} onSelect={() => filtrar(c)}>
            {t(`audit.category.${BORDE[c]}`)}
          </CategoryChip>
        ))}
      </div>

      <section
        className="flex flex-col gap-s3"
        data-testid="INV-NOTIF-UNIT-001"
        aria-busy={filtro !== mostrado}
      >
        {notificaciones.length ? (
          notificaciones.map((n) => (
            <NotificationCard
              key={n.id}
              icon={ICONO[n.category]}
              title={tDinamico(n.titleKey, n.titleKey)}
              timestampLabel={formatRelative(n.createdAt, locale)}
              read={n.readAt !== null}
              readLabel={t('investor.notifications.read')}
              {...(n.id === primeraSinLeer ? { testId: 'INV-NOTIF-READ-002' } : {})}
              {...(mostrado ? { category: BORDE[n.category] } : {})}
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
