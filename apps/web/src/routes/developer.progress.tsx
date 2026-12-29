import type { StageState } from '@plataforma/shared'
import { AVISO_DEL_PLAZO_MS } from '@plataforma/shared/avance'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { AlertCircle } from 'lucide-react'
import { useEffect } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { etapaQueries, invalidaciones, invalidar } from '#/api/queries'
import type { ProgressRow } from '#/api/types'
import { Loading } from '#/components/domain/Loading'
import { PrimaryButton } from '#/components/domain/PrimaryButton'
import { ProgressTimeline, type TimelineStage } from '#/components/domain/ProgressTimeline'
import { StatCard } from '#/components/domain/StatCard'
import { StatusPill } from '#/components/domain/StatusPill'
import { PanelLayout } from '#/components/PanelLayout'
import type { TranslationKey } from '#/i18n/dictionary'
import { formatDate, formatMonthYear, formatPercent } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL, CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { cn } from '#/lib/cn'
import { claveEstadoStage } from '#/lib/investor'
import { claveDelFirmante, pasosQueSeFirman } from '#/lib/reglasDeLaEtapa'
import { avanceDeStages } from '#/lib/stageProgress'

export const Route = createFileRoute('/developer/progress')({
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(etapaQueries.progreso())
  },
  component: DeveloperProgress
})

function nodoDe(state: string): TimelineStage['state'] {
  if (state === 'Completed') return 'completed'
  if (state === 'InProgress' || state === 'Observed') return 'current'
  return 'pending'
}

/** Lo mismo que avisa la campana, dicho en la etapa; una completada ya no espera nada. */
function claveDelPlazo(deadline: string, state: StageState): TranslationKey {
  const falta = Date.parse(deadline) - Date.now()
  if (state === 'Completed' || falta > AVISO_DEL_PLAZO_MS) return 'stage.rules.summaryDeadline'
  return falta < 0 ? 'stage.rules.summaryOverdue' : 'stage.rules.summaryDueSoon'
}

interface DetalleStage {
  stageId: string
  name: string
  state: StageState
  weightBps: number
  policy: ProgressRow['policy']
  certifiedAt: string | null
}

function DeveloperProgress() {
  const { t, locale } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: filas, error } = useQuery(etapaQueries.progreso())

  const reanudar = useMutation({
    mutationFn: (stageId: string) => api.setMilestoneState(stageId, 'InProgress'),
    onSuccess: () => invalidar(queryClient, invalidaciones.etapaCambiada())
  })

  // Verlos acá es leerlos: la campana del developer trae a esta pantalla.
  const { mutate: marcarLeidos } = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => api.markNotificationRead(id))),
    onSuccess: () => invalidar(queryClient, invalidaciones.avisosDeEtapasLeidos())
  })
  useEffect(() => {
    const sinLeer = (filas ?? []).flatMap((f) => f.noticeIds)
    if (sinLeer.length > 0) marcarLeidos(sinLeer)
  }, [filas, marcarLeidos])

  const observadas = (filas ?? []).filter((f) => f.state === 'Observed')

  const porProyecto = new Map<
    string,
    {
      nombre: string
      stages: TimelineStage[]
      detalle: DetalleStage[]
      estimatedDelivery: string | null
    }
  >()
  for (const f of filas ?? []) {
    const actual = porProyecto.get(f.projectId) ?? {
      nombre: f.projectName,
      stages: [],
      detalle: [],
      estimatedDelivery: f.estimatedDelivery
    }
    actual.stages.push({
      sequenceOrder: f.sequenceOrder,
      name: f.stageName,
      state: nodoDe(f.state)
    })
    actual.detalle.push({
      stageId: f.stageId,
      name: f.stageName,
      state: f.state,
      weightBps: f.weightBps,
      policy: f.policy,
      certifiedAt: f.certifiedAt
    })
    porProyecto.set(f.projectId, actual)
  }

  const etapas = [...porProyecto.values()].flatMap((p) => p.stages)
  const completadas = etapas.filter((s) => s.state === 'completed').length
  const enCurso = etapas.filter((s) => s.state === 'current').length
  const pendientes = etapas.filter((s) => s.state === 'pending').length

  const cuenta = (n: number) => (filas ? String(n) : t('panel.emptyValue'))

  return (
    <PanelLayout
      title={t('developer.progress.title')}
      context={t('developer.progress.context')}
      back={{
        label: t('nav.backToPanel'),
        onClick: () => void navigate({ to: '/developer' })
      }}
    >
      <section className="grid grid-cols-3 gap-s3">
        <StatCard value={cuenta(completadas)} label={t('developer.progress.completed')} />
        <StatCard value={cuenta(enCurso)} label={t('developer.progress.inProgress')} />
        <StatCard value={cuenta(pendientes)} label={t('developer.progress.pending')} />
      </section>

      {observadas.length ? (
        <section
          className={cn('flex flex-col gap-s3', CARD_SHELL)}
          data-testid="DEV-PROGRESS-RESUME"
        >
          <h2 className="flex items-center gap-s2 text-body font-bold text-text-primary">
            <AlertCircle className="size-icon-inline text-pending" aria-hidden="true" />
            {t('developer.progress.observedTitle')}
          </h2>
          <ul className="flex flex-col gap-s2">
            {observadas.map((f) => (
              <li
                key={f.stageId}
                className="flex items-center justify-between gap-s3 rounded-md bg-surface-alt p-s3"
              >
                <div className="flex flex-col gap-s1">
                  <span className="text-body-sm font-medium text-text-primary">
                    {f.projectName} · {f.stageName}
                  </span>
                  <StatusPill tone="pending" className="self-start">
                    {t('status.observed')}
                  </StatusPill>
                  {f.observationNote ? (
                    <p className="whitespace-pre-line text-body-sm text-text-secondary">
                      {t('developer.progress.observationNote', { note: f.observationNote })}
                    </p>
                  ) : null}
                </div>
                <PrimaryButton
                  testId="DEV-PROGRESS-RESUME-BTN"
                  onClick={() => reanudar.mutate(f.stageId)}
                  loading={reanudar.isPending && reanudar.variables === f.stageId}
                  disabled={reanudar.isPending}
                >
                  {t('developer.progress.resume')}
                </PrimaryButton>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-s3" data-testid="DEV-PROGRESS-001">
        {!filas ? (
          error ? (
            <p role="alert" className={CARD_SHELL_EMPTY}>
              {t(claveDeError(error))}
            </p>
          ) : (
            <Loading />
          )
        ) : porProyecto.size ? (
          [...porProyecto.entries()].map(([id, p]) => {
            const idxActual = p.stages.findIndex((s) => s.state === 'current')
            const total = p.stages.length
            const porcentaje = avanceDeStages(p.detalle)
            return (
              <article key={id} className={cn('flex flex-col gap-s4', CARD_SHELL)}>
                <h2 className="text-body font-bold text-text-primary">{p.nombre}</h2>

                <div className="flex flex-col gap-s2">
                  <span className="text-body font-bold text-text-primary">
                    {t('developer.progress.overallProgress', { percent: String(porcentaje) })}
                  </span>
                  <div
                    role="progressbar"
                    aria-label={p.nombre}
                    aria-valuenow={porcentaje}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-2 w-full overflow-hidden rounded-full bg-surface-alt"
                  >
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${porcentaje}%` }}
                    />
                  </div>
                </div>

                <ProgressTimeline
                  stages={p.stages}
                  ariaLabel={t('developer.progress.timelineAria', { project: p.nombre })}
                  {...(idxActual >= 0
                    ? {
                        currentLabel: t('developer.progress.currentStage', {
                          number: String(idxActual + 1),
                          name: p.stages[idxActual].name
                        })
                      }
                    : {})}
                  {...(p.estimatedDelivery
                    ? {
                        finalizationLabel: t('developer.progress.delivery', {
                          date: formatMonthYear(p.estimatedDelivery, locale)
                        })
                      }
                    : {})}
                />

                <div className="flex flex-col gap-s3">
                  <h3 className="text-body-sm font-bold text-text-primary">
                    {t('developer.progress.stageDetail')}
                  </h3>
                  <ul className="flex flex-col gap-s2">
                    {p.detalle.map((s, i) => (
                      <li
                        key={s.stageId}
                        className="flex items-center justify-between gap-s3 rounded-md bg-surface-alt p-s3"
                      >
                        <span className="flex flex-col gap-s1">
                          <span className="text-body-sm font-medium text-text-primary">
                            {s.name}
                          </span>
                          <span className="text-caption text-text-muted">
                            {t('developer.progress.stageOf', {
                              number: String(i + 1),
                              total: String(total)
                            })}
                            {s.certifiedAt ? ` · ${formatMonthYear(s.certifiedAt, locale)}` : ''}
                          </span>
                          <span className="text-caption text-text-muted">
                            {t('stage.rules.summary', {
                              percent: formatPercent(s.weightBps / 10_000, locale, 2),
                              deadline: s.policy?.deadline
                                ? t(claveDelPlazo(s.policy.deadline, s.state), {
                                    date: formatDate(s.policy.deadline, locale)
                                  })
                                : t('stage.rules.noDeadline')
                            })}
                          </span>
                          <FirmasConfiguradas policy={s.policy} />
                        </span>
                        <StatusPill tone={s.state === 'Completed' ? 'verified' : 'pending'}>
                          {t(claveEstadoStage(s.state))}
                        </StatusPill>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            )
          })
        ) : (
          <p className={CARD_SHELL_EMPTY}>{t('developer.progress.empty')}</p>
        )}
      </section>
    </PanelLayout>
  )
}

/** Los pasos que firma alguien más que el operador; sin ninguno, no hay nada que contar. */
function FirmasConfiguradas({ policy }: { policy: ProgressRow['policy'] }) {
  const { t } = useTranslation()
  return pasosQueSeFirman(policy).map(({ paso, conjunto }) =>
    conjunto ? (
      <span key={paso} className="text-caption text-text-muted">
        {t(paso)}: {t(...claveDelFirmante(conjunto))}
      </span>
    ) : null
  )
}
