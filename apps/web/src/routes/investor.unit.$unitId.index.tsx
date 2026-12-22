import { useQueries, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Building2, ChevronRight, FileText, Images, MapPin } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, projectCoverUrl } from '#/api/port'
import {
  archivoQueries,
  contratoQueries,
  evidenciaQueries,
  proyectoQueries,
  unidadQueries
} from '#/api/queries'
import { BuildingSchematic } from '#/components/domain/BuildingSchematic'
import { ImageGalleryModal } from '#/components/domain/ImageGalleryModal'
import { Loading } from '#/components/domain/Loading'
import { LocationMapModal } from '#/components/domain/LocationMapModal'
import { PrimaryButton } from '#/components/domain/PrimaryButton'
import { StageChips } from '#/components/domain/StageChips'
import { PanelLayout } from '#/components/PanelLayout'
import { PruebaDelPaquete } from '#/components/PruebaDelPaquete'
import { TimelineDelProyecto } from '#/components/TimelineDelProyecto'
import { Dialog, DialogContent, DialogTitle } from '#/components/ui/dialog'
import { formatCurrency, formatMonthYear, formatRelative } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { useAnnounce } from '#/lib/announce'
import { useRegistrarApertura } from '#/lib/aperturas'
import { useObjectUrls } from '#/lib/blobUrls'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'
import { etiquetasDeGaleria } from '#/lib/etiquetas'
import {
  claveEstadoStage,
  claveNovedad,
  confirmacionesNuevas,
  esFoto,
  intervaloDeNovedades,
  reintentarSiNoEsAusencia,
  unicosPorStageId
} from '#/lib/investor'
import { avanceDeStages, timelineDeStages } from '#/lib/stageProgress'

export const Route = createFileRoute('/investor/unit/$unitId/')({
  loader: ({ context: { queryClient }, params: { unitId } }) => {
    void queryClient.prefetchQuery(unidadQueries.detalle(unitId))
  },
  component: InvestorUnitDetail
})

function InvestorUnitDetail() {
  const { unitId } = Route.useParams()
  const { t, locale } = useTranslation()
  const navigate = useNavigate()
  const announce = useAnnounce()

  const [galeria, setGaleria] = useState(false)
  const [mapa, setMapa] = useState(false)
  const [edificio, setEdificio] = useState(false)
  const [bundleId, setBundleId] = useState<string | null>(null)
  const objectUrl = useObjectUrls()

  const { data: unidad, error } = useQuery({
    ...unidadQueries.detalle(unitId),
    retry: reintentarSiNoEsAusencia
  })

  const { data: news } = useQuery({
    ...unidadQueries.novedades(unitId),
    enabled: Boolean(unidad),
    retry: reintentarSiNoEsAusencia,
    refetchInterval: (query) => intervaloDeNovedades(query.state.data),
    refetchIntervalInBackground: true
  })

  const noticiasPrevias = useRef<{ id: string; status: string | null }[]>([])
  useEffect(() => {
    if (!news) return
    const nuevas = confirmacionesNuevas(noticiasPrevias.current, news)
    if (nuevas > 0) announce(t('investor.unit.newsConfirmed', { count: String(nuevas) }))
    noticiasPrevias.current = news
  }, [news, announce, t])

  const { data: proyecto } = useQuery({
    ...proyectoQueries.detalle(unidad?.projectId ?? ''),
    enabled: Boolean(unidad?.projectId),
    retry: reintentarSiNoEsAusencia
  })

  const { data: documentos } = useQuery({
    ...proyectoQueries.documentos(unidad?.projectId ?? ''),
    enabled: Boolean(unidad?.projectId),
    retry: reintentarSiNoEsAusencia
  })

  const { data: contrato } = useQuery({
    ...contratoQueries.deUnidad(unitId),
    enabled: Boolean(unidad),
    retry: reintentarSiNoEsAusencia
  })

  const { data: schematic } = useQuery({
    ...proyectoQueries.esquema(unidad?.projectId ?? ''),
    enabled: edificio && Boolean(unidad?.projectId)
  })

  const { data: bundleFiles, isError: bundleConError } = useQuery({
    ...evidenciaQueries.delBundle(bundleId ?? ''),
    enabled: Boolean(bundleId)
  })

  useRegistrarApertura(unidad ? { de: 'unidad', id: unidad.id } : null)
  const stages = unicosPorStageId(unidad?.stages ?? [])
  const stageDelBundle = stages.find((s) => s.bundleId === bundleId)
  useRegistrarApertura(
    stageDelBundle && bundleFiles ? { de: 'etapa', id: stageDelBundle.stageId } : null
  )

  const fotos = (documentos ?? []).filter((d) => esFoto(d.evidenceType, d.mimeType))
  const blobs = useQueries({
    queries: fotos.map((f) => ({
      ...archivoQueries.url(f.id, objectUrl),
      enabled: Boolean(unidad) && galeria
    }))
  })
  const portada = proyecto ? projectCoverUrl(proyecto.id, proyecto.coverUpdatedAt) : null
  const imagenes = [
    ...(portada ? [{ url: portada, alt: t('investor.unit.gallery') }] : []),
    ...fotos.flatMap((_f, i) => {
      const url = blobs[i]?.data
      return url ? [{ url, alt: t('investor.unit.gallery') }] : []
    })
  ]
  const cantidadDeImagenes = (portada ? 1 : 0) + fotos.length

  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
    return (
      <PanelLayout title={t('investor.units.title')}>
        <p data-testid="INV-UNIT-DETAIL-001">
          {error.status === 403 ? t('error.forbidden') : t('error.notFound')}
        </p>
      </PanelLayout>
    )
  }

  const timeline = timelineDeStages(stages)
  const actual = timeline.find((s) => s.state === 'current')
  const avance = avanceDeStages(stages)
  const ubicacion = [unidad?.city, unidad?.country].filter(Boolean).join(', ')
  const tienePisos = (schematic ?? []).some((p) => p.floor != null) || unidad?.floor != null

  const unidadesEsquema = (schematic ?? []).flatMap((piso) =>
    piso.floor == null
      ? []
      : piso.units
          .filter((u) => u.floor != null)
          .map((u) => ({
            id: u.id,
            unitReference: u.unitReference,
            floor: u.floor as number,
            state:
              u.id === unitId
                ? ('mine' as const)
                : u.status === 'available'
                  ? ('available' as const)
                  : ('occupied' as const)
          }))
  )
  const esquema =
    unidad && unidad.floor != null && unidadesEsquema.length
      ? { unidad, floor: unidad.floor, unidades: unidadesEsquema }
      : null

  return (
    <PanelLayout
      title={unidad?.unitReference ?? t('investor.units.title')}
      context={unidad ? unidad.projectName : null}
      back={{
        label: t('investor.unit.back'),
        onClick: () => void navigate({ to: '/investor/units' })
      }}
    >
      <section className="flex flex-col gap-s4" data-testid="INV-UNIT-DETAIL-001">
        {!unidad ? (
          <Loading />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-s3">
              <button
                type="button"
                onClick={() => setGaleria(true)}
                disabled={cantidadDeImagenes === 0}
                className="relative overflow-hidden rounded-xl bg-surface-alt disabled:cursor-not-allowed disabled:opacity-60"
                aria-label={t('investor.unit.openGallery')}
              >
                {portada ? (
                  <img
                    src={portada}
                    alt=""
                    className="aspect-video w-full object-cover"
                    fetchPriority="high"
                  />
                ) : (
                  <span className="flex aspect-video items-center justify-center text-disabled">
                    <Building2 size={28} aria-hidden="true" />
                  </span>
                )}
                {cantidadDeImagenes ? (
                  <span className="absolute bottom-s2 left-s2 rounded-full bg-black/50 px-s3 py-s1 text-caption text-white">
                    {t('investor.unit.photosCount', { count: String(cantidadDeImagenes) })}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => setMapa(true)}
                disabled={proyecto?.latitude == null || proyecto?.longitude == null}
                className="overflow-hidden rounded-xl bg-card text-left shadow-e1 disabled:cursor-not-allowed disabled:opacity-60"
                aria-label={t('investor.unit.openMap')}
              >
                {proyecto?.latitude != null && proyecto.longitude != null ? (
                  <span className="block aspect-video">
                    <LocationMapModal
                      open
                      variant="preview"
                      latitude={proyecto.latitude}
                      longitude={proyecto.longitude}
                      labels={{
                        title: t('investor.unit.location'),
                        close: t('map.close'),
                        marker: t('map.marker')
                      }}
                    />
                  </span>
                ) : (
                  <span className="flex aspect-video items-center justify-center bg-surface-alt text-primary">
                    <MapPin className="size-icon-stat" aria-hidden="true" />
                  </span>
                )}
                {ubicacion ? (
                  <span className="block truncate px-s3 py-s2 text-caption text-text-muted">
                    {ubicacion}
                  </span>
                ) : null}
              </button>
            </div>

            {tienePisos ? (
              <PrimaryButton onClick={() => setEdificio(true)}>
                <Building2 className="size-icon-inline" aria-hidden="true" />
                {t('investor.unit.building')}
              </PrimaryButton>
            ) : null}

            <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
              <h2 className="text-body font-bold text-text-primary">
                {t('investor.unit.details')}
              </h2>
              <dl className="flex flex-col gap-s2 text-body-sm">
                <div className="flex justify-between gap-s2">
                  <dt className="text-text-muted">{t('investor.unit.project')}</dt>
                  <dd className="font-bold">
                    <Link
                      to="/project/$projectId"
                      params={{ projectId: unidad.projectId }}
                      className="text-primary underline underline-offset-2"
                    >
                      {unidad.projectName}
                    </Link>
                  </dd>
                </div>
                <div className="flex justify-between gap-s2">
                  <dt className="text-text-muted">{t('investor.unit.unit')}</dt>
                  <dd className="font-bold text-text-primary">{unidad?.unitReference}</dd>
                </div>
                {unidad?.floor != null ? (
                  <div className="flex justify-between gap-s2">
                    <dt className="text-text-muted">{t('investor.unit.floor')}</dt>
                    <dd className="font-bold text-text-primary">{unidad.floor}</dd>
                  </div>
                ) : null}
                {unidad?.sizeM2 != null ? (
                  <div className="flex justify-between gap-s2">
                    <dt className="text-text-muted">{t('investor.unit.surface')}</dt>
                    <dd className="font-bold text-text-primary">
                      {t('investor.unit.m2', { size: String(unidad.sizeM2) })}
                    </dd>
                  </div>
                ) : null}
                {unidad?.priceMinorUnits != null && unidad.currency ? (
                  <div className="flex justify-between gap-s2">
                    <dt className="text-text-muted">{t('investor.unit.investment')}</dt>
                    <dd className="font-bold text-text-primary">
                      {formatCurrency(unidad.priceMinorUnits, unidad.currency, locale)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-s2">
                  <dt className="text-text-muted">{t('investor.unit.status')}</dt>
                  <dd className="font-bold text-text-primary">
                    {t(`unitStatus.${unidad.status}`)}
                  </dd>
                </div>
                {proyecto?.estimatedDelivery ? (
                  <div className="flex justify-between gap-s2">
                    <dt className="text-text-muted">{t('investor.unit.delivery')}</dt>
                    <dd className="font-bold text-text-primary">
                      {formatMonthYear(String(proyecto.estimatedDelivery), locale)}
                    </dd>
                  </div>
                ) : null}
                {ubicacion ? (
                  <div className="flex justify-between gap-s2">
                    <dt className="text-text-muted">{t('investor.unit.location')}</dt>
                    <dd className="font-bold text-text-primary">{ubicacion}</dd>
                  </div>
                ) : null}
              </dl>
            </article>

            <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
              <h2 className="text-body font-bold text-text-primary">
                {t('investor.unit.progress')}
              </h2>
              {actual ? (
                <p className="text-body-sm text-text-secondary">
                  {t('investor.unit.currentStage', {
                    name: actual.name,
                    percent: String(avance)
                  })}
                </p>
              ) : null}
              <TimelineDelProyecto stages={timeline} entrega={proyecto?.estimatedDelivery} />
            </article>

            <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
              <h2 className="text-body font-bold text-text-primary">{t('investor.unit.news')}</h2>
              <div className="flex flex-col gap-s2" data-testid="INV-UNIT-NEWS-002">
                {news?.length ? (
                  news.slice(0, 3).map((n) => (
                    <div key={n.id} className="flex items-center gap-s3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary-light text-primary">
                        <Images className="size-icon-inline" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body-sm text-text-primary">
                          {t(claveNovedad(n.eventType), {
                            stage: n.stageName ?? '',
                            state: n.toState ? t(claveEstadoStage(n.toState)) : ''
                          })}
                        </span>
                        <span className="text-caption text-text-muted">
                          {formatRelative(String(n.createdAt), locale)}
                        </span>
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-body-sm text-text-muted">
                    {news ? t('investor.unit.newsEmpty') : t('common.loading')}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="self-start text-body-sm font-medium text-primary"
                onClick={() =>
                  void navigate({
                    to: '/investor/unit/$unitId/notifications',
                    params: { unitId }
                  })
                }
              >
                {t('investor.unit.viewAllNews')}
              </button>
            </article>

            <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
              <h2 className="text-body font-bold text-text-primary">
                {t('investor.unit.contract')}
              </h2>
              {contrato ? (
                <p className="text-body-sm text-text-secondary">
                  {t('investor.unit.contractAmount', {
                    amount: formatCurrency(contrato.totalMinorUnits, contrato.currency, locale)
                  })}
                </p>
              ) : null}
              <PrimaryButton
                onClick={() =>
                  void navigate({ to: '/investor/unit/$unitId/contract', params: { unitId } })
                }
              >
                <FileText className="size-icon-inline" aria-hidden="true" />
                {t('investor.unit.viewContract')}
              </PrimaryButton>
            </article>

            <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
              <h2 className="text-body font-bold text-text-primary">
                {t('investor.unit.evidenceByStage')}
              </h2>
              <p className="text-caption text-text-muted">{t('investor.unit.tapMilestone')}</p>
              <StageChips
                ariaLabel={t('investor.unit.stagesAria')}
                stages={stages.map((s) => ({
                  number: s.sequenceOrder,
                  anchored: Boolean(s.txid),
                  bundleId: s.bundleId ?? undefined
                }))}
                onOpenStage={setBundleId}
              />
            </article>

            <button
              type="button"
              className="flex items-center justify-between rounded-xl bg-card p-s4 text-left shadow-e1"
              onClick={() =>
                void navigate({ to: '/investor/unit/$unitId/dossier', params: { unitId } })
              }
            >
              <span className="text-body font-medium text-text-primary">
                {t('investor.unit.dossier')}
              </span>
              <ChevronRight className="size-icon-inline text-text-muted" aria-hidden="true" />
            </button>
          </>
        )}
      </section>

      <ImageGalleryModal
        open={galeria}
        onClose={() => setGaleria(false)}
        images={imagenes}
        testId="INV-UNIT-GALLERY-001"
        labels={etiquetasDeGaleria(t, 'investor.unit.gallery')}
      />

      {proyecto?.latitude != null && proyecto.longitude != null ? (
        <LocationMapModal
          open={mapa}
          onClose={() => setMapa(false)}
          testId="INV-UNIT-LOC-001"
          latitude={proyecto.latitude}
          longitude={proyecto.longitude}
          addressLabel={ubicacion || undefined}
          labels={{
            title: t('investor.unit.location'),
            close: t('map.close'),
            marker: t('map.marker')
          }}
        />
      ) : null}

      <Dialog open={edificio} onOpenChange={(abierto) => !abierto && setEdificio(false)}>
        <DialogContent data-testid="INV-UNIT-BUILDING-001" className="max-w-lg">
          <DialogTitle className="text-h2 font-bold text-text-primary">
            {t('schematic.title')}
          </DialogTitle>
          {esquema ? (
            <BuildingSchematic
              projectName={esquema.unidad.projectName}
              units={esquema.unidades}
              labels={{
                title: t('schematic.title'),
                available: t('schematic.available'),
                occupied: t('schematic.occupied'),
                mine: t('schematic.mine'),
                access: t('schematic.access'),
                floorPrefix: t('schematic.floorPrefix'),
                callout: t('schematic.callout', {
                  floor: String(esquema.floor),
                  unit: esquema.unidad.unitReference,
                  size:
                    esquema.unidad.sizeM2 != null
                      ? t('investor.unit.m2', { size: String(esquema.unidad.sizeM2) })
                      : ''
                }),
                disclaimer: t('schematic.disclaimer')
              }}
            />
          ) : schematic ? (
            <p className="text-body-sm text-text-muted">{t('error.notFound')}</p>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(bundleId)} onOpenChange={() => setBundleId(null)}>
        <DialogContent data-testid="INV-STAGE-MILESTONE-001">
          <DialogTitle className="text-h2 font-bold text-text-primary">
            {stageDelBundle?.name ?? t('investor.stage.milestone')}
          </DialogTitle>
          <PruebaDelPaquete
            paquete={bundleFiles}
            conError={bundleConError}
            txid={stageDelBundle?.txid ?? null}
          />
        </DialogContent>
      </Dialog>
    </PanelLayout>
  )
}
