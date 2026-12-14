import { projectCoverUrl } from '#/api/port'
import type { Project } from '#/api/types'
import { ProjectCard } from '#/components/domain/ProjectCard'
import { useTranslation } from '#/i18n/useTranslation'
import { useAbrirConPrecarga } from '#/lib/intencion'
import { avanceDeStages, TONO_PROYECTO } from '#/lib/stageProgress'

interface TarjetaDeProyectoProps {
  proyecto: Project
  favorito: boolean
  onAlternar: (proyecto: Project) => void
  favoriteTestId?: string
}

/** El proyecto como lo ve un investor en Comprar y en Favoritos. */
export function TarjetaDeProyecto({
  proyecto,
  favorito,
  onAlternar,
  favoriteTestId
}: TarjetaDeProyectoProps) {
  const { t } = useTranslation()
  const abrir = useAbrirConPrecarga()
  const ubicacion = [proyecto.city, proyecto.country].filter(Boolean).join(', ')

  return (
    <ProjectCard
      name={proyecto.name}
      imageUrl={projectCoverUrl(proyecto.id, proyecto.coverUpdatedAt)}
      location={ubicacion || null}
      status={{
        label: t(`project.status.${proyecto.status}`),
        tone: TONO_PROYECTO[proyecto.status]
      }}
      progress={avanceDeStages(proyecto.stages)}
      {...abrir({ to: '/project/$projectId', params: { projectId: proyecto.id } })}
      labels={{ from: t('project.from') }}
      favorited={favorito}
      onToggleFavorite={() => onAlternar(proyecto)}
      favoriteAriaLabel={t(favorito ? 'investor.favorites.unsave' : 'investor.favorites.save')}
      {...(favoriteTestId ? { favoriteTestId } : {})}
    />
  )
}
