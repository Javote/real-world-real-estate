import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { proyectoQueries } from '#/api/queries'
import { StatusPill } from '#/components/domain/StatusPill'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'
import { claveEstadoStage } from '#/lib/investor'

/** Todas las etapas de los proyectos del certificador, también las que ya certificó. */
export function EtapasDeMisProyectos() {
  const { t } = useTranslation()
  const { data: proyectos } = useQuery(proyectoQueries.lista())

  if (!proyectos?.length) return null

  return (
    <section className="flex flex-col gap-s3">
      <h2 className="text-h2 font-bold text-text-primary">{t('certifier.queue.allStages')}</h2>
      {proyectos.map((proyecto) => (
        <article key={proyecto.id} className={cn('flex flex-col gap-s2', CARD_SHELL)}>
          <h3 className="text-body font-bold text-text-primary">{proyecto.name}</h3>
          <ul className="flex flex-col">
            {proyecto.stages.map((etapa) => (
              <li key={etapa.id}>
                <Link
                  to="/certifier/stage/$stageId"
                  params={{ stageId: etapa.id }}
                  className="flex items-center justify-between gap-s3 rounded-md py-s2 text-body-sm"
                >
                  <span className="min-w-0 text-primary underline underline-offset-2">
                    {t('panel.certifier.stageLine', {
                      number: String(etapa.sequenceOrder),
                      name: etapa.name
                    })}
                  </span>
                  <StatusPill tone={etapa.state === 'Completed' ? 'verified' : 'pending'}>
                    {t(claveEstadoStage(etapa.state))}
                  </StatusPill>
                </Link>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  )
}
