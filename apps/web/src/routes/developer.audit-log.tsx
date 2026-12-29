import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { auditoriaQueries } from '#/api/queries'
import type { AuditCategory } from '#/components/domain/AuditEventCard'
import { CategoryChip } from '#/components/domain/Chips'
import { ListaDeEventos } from '#/components/ListaDeEventos'
import { PanelLayout } from '#/components/PanelLayout'
import { useTranslation } from '#/i18n/useTranslation'

const CATEGORIAS: readonly AuditCategory[] = [
  'etapa',
  'certificador',
  'firma',
  'liberacion',
  'documento'
]

function categoriaDe(action: string): AuditCategory {
  if (action.includes('CERTIFY')) return 'certificador'
  if (action.includes('SIGN') || action.includes('DOSSIER')) return 'firma'
  if (action.includes('RELEASE')) return 'liberacion'
  if (action.includes('EVIDENCE') || action.includes('DOCUMENT')) return 'documento'
  return 'etapa'
}

export const Route = createFileRoute('/developer/audit-log')({
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(auditoriaQueries.lista())
  },
  component: AuditLog
})

function AuditLog() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [filtro, setFiltro] = useState<AuditCategory | null>(null)

  const { data, error } = useQuery(auditoriaQueries.lista())

  const eventos = data?.items.filter((e) => filtro === null || categoriaDe(e.action) === filtro)

  return (
    <PanelLayout
      title={t('developer.audit.title')}
      context={t('developer.audit.context')}
      back={{
        label: t('nav.back'),
        onClick: () => void navigate({ to: '/developer' })
      }}
    >
      <div
        className="-mx-s4 flex gap-s2 overflow-x-auto px-s4 pb-s1"
        data-testid="DEV-AUDIT-FILTER-002"
      >
        <CategoryChip selected={filtro === null} onSelect={() => setFiltro(null)}>
          {t('developer.audit.all')}
        </CategoryChip>
        {CATEGORIAS.map((c) => (
          <CategoryChip key={c} selected={filtro === c} onSelect={() => setFiltro(c)}>
            {t(`audit.category.${c}`)}
          </CategoryChip>
        ))}
      </div>

      <section className="flex flex-col gap-s3" data-testid="DEV-AUDIT-LIST-001">
        <h2 className="sr-only">{t('developer.audit.context')}</h2>
        <ListaDeEventos
          eventos={eventos}
          error={error}
          vacio={t('developer.audit.empty')}
          categoriaDe={categoriaDe}
          modalTestId="DEV-AUDIT-VERIFY-001"
        />
      </section>
    </PanelLayout>
  )
}
