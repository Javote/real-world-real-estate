import { useNavigate } from '@tanstack/react-router'
import { ProgressTimeline, type TimelineStage } from '#/components/domain/ProgressTimeline'
import { formatMonthYear } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'

interface TimelineDelProyectoProps {
  stages: TimelineStage[]
  entrega: string | null | undefined
  /** Con él, tocar una etapa la abre y se anuncia cuál es la actual. */
  navegable?: { projectId: string; idPorOrden: Record<number, string> }
}

export function TimelineDelProyecto({ stages, entrega, navegable }: TimelineDelProyectoProps) {
  const { t, locale } = useTranslation()
  const navigate = useNavigate()
  const actual = navegable && stages.find((s) => s.state === 'current')

  return (
    <ProgressTimeline
      stages={stages}
      ariaLabel={t('investor.project.timelineAria')}
      currentLabel={actual && t('investor.project.currentStage', { name: actual.name })}
      finalizationLabel={
        entrega
          ? t('investor.project.delivery', { date: formatMonthYear(String(entrega), locale) })
          : undefined
      }
      {...(navegable
        ? {
            onSelectStage: (s) => {
              void navigate({
                to: '/project/$projectId/stage/$stageId',
                params: {
                  projectId: navegable.projectId,
                  stageId: navegable.idPorOrden[s.sequenceOrder]
                }
              })
            }
          }
        : {})}
    />
  )
}
