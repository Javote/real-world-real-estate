import type { LucideIcon } from 'lucide-react'
import { FileCheck2, FileText, ShieldCheck, Signature } from 'lucide-react'
import type { AuditCategory } from '#/components/domain/AuditEventCard'
import { CategoryChip } from '#/components/domain/Chips'
import { useTranslation } from '#/i18n/useTranslation'
import { CATEGORIAS, type NotifCategory } from '#/lib/categoriaDeNotificacion'

export const ICONO_DE_CATEGORIA: Record<NotifCategory, LucideIcon> = {
  stage: ShieldCheck,
  document: FileText,
  release: FileCheck2,
  signature: Signature,
  certificate: ShieldCheck
}

export const BORDE_DE_CATEGORIA: Record<NotifCategory, AuditCategory> = {
  stage: 'etapa',
  document: 'documento',
  release: 'liberacion',
  signature: 'firma',
  certificate: 'certificador'
}

export function FiltroDeNotificaciones({
  filtro,
  onFiltrar
}: {
  filtro: NotifCategory | null
  onFiltrar: (categoria: NotifCategory | null) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="-mx-s4 flex gap-s2 overflow-x-auto px-s4 pb-s1">
      <CategoryChip selected={filtro === null} onSelect={() => onFiltrar(null)}>
        {t('developer.audit.all')}
      </CategoryChip>
      {CATEGORIAS.map((c) => (
        <CategoryChip key={c} selected={filtro === c} onSelect={() => onFiltrar(c)}>
          {t(`audit.category.${BORDE_DE_CATEGORIA[c]}`)}
        </CategoryChip>
      ))}
    </div>
  )
}
