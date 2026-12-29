import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { FileText, Images } from 'lucide-react'
import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { archivoQueries, etapaQueries, evidenciaQueries, proyectoQueries } from '#/api/queries'
import { DocumentCard } from '#/components/domain/DocumentCard'
import { ImageGalleryModal } from '#/components/domain/ImageGalleryModal'
import { Loading } from '#/components/domain/Loading'
import { PrimaryButton } from '#/components/domain/PrimaryButton'
import { TxidModal } from '#/components/domain/TxidModal'
import { VerificationBadge } from '#/components/domain/VerificationBadge'
import { PanelLayout } from '#/components/PanelLayout'
import { PruebaDelPaquete } from '#/components/PruebaDelPaquete'
import { ReglasDeLaEtapa } from '#/components/ReglasDeLaEtapa'
import { Dialog, DialogContent, DialogTitle } from '#/components/ui/dialog'
import { VisorDeEvidencia } from '#/components/VisorDeEvidencia'
import {
  formatCoordinate,
  formatDate,
  formatDateTime,
  formatHoraDeCamara,
  formatMonthYear
} from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { descargarEvidencia, useRegistrarApertura } from '#/lib/aperturas'
import { useObjectUrls } from '#/lib/blobUrls'
import { CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { etiquetasDeDocumento, etiquetasDeGaleria, etiquetasDeTxid } from '#/lib/etiquetas'
import {
  anclajeVigenteDelStage,
  esFoto,
  formatoArchivo,
  reintentarSiNoEsAusencia
} from '#/lib/investor'

export const Route = createFileRoute('/project/$projectId/stage/$stageId')({
  loader: ({ context: { queryClient }, params: { projectId, stageId } }) => {
    void queryClient.prefetchQuery(proyectoQueries.etapas(projectId))
    void queryClient.prefetchQuery(etapaQueries.detalle(projectId, stageId))
    void queryClient.prefetchQuery(proyectoQueries.documentos(projectId))
  },
  component: InvestorStageDetail
})

function InvestorStageDetail() {
  const { projectId, stageId } = Route.useParams()
  const { t, locale } = useTranslation()
  const navigate = useNavigate()

  const [galeria, setGaleria] = useState(false)
  const [fotoInicial, setFotoInicial] = useState(0)
  const [docId, setDocId] = useState<string | null>(null)
  const [hito, setHito] = useState(false)
  const [pruebaDe, setPruebaDe] = useState<string | null>(null)
  const [txidModal, setTxidModal] = useState<{ txid: string; at: string; label: string } | null>(
    null
  )
  const objectUrl = useObjectUrls()

  const { data: stages } = useQuery({
    ...proyectoQueries.etapas(projectId),
    retry: reintentarSiNoEsAusencia
  })

  const {
    data: stage,
    error,
    isPending
  } = useQuery({
    ...etapaQueries.detalle(projectId, stageId),
    retry: reintentarSiNoEsAusencia
  })

  const { data: bundleFiles } = useQuery({
    ...evidenciaQueries.delBundle(stage?.bundle?.id ?? ''),
    enabled: hito && Boolean(stage?.bundle?.id)
  })

  const { data: documentosDelProyecto, error: errorDocumentos } = useQuery({
    ...proyectoQueries.documentos(projectId),
    retry: reintentarSiNoEsAusencia
  })

  useRegistrarApertura(stage ? { de: 'etapa', id: stage.id } : null)

  const fotos = (stage?.evidences ?? []).filter((e) => esFoto(e.evidenceType, e.mimeType))
  const docs = (stage?.evidences ?? []).filter((e) => !esFoto(e.evidenceType, e.mimeType))

  const { data: urls } = useQuery({
    ...archivoQueries.fotosDeEtapa(
      stageId,
      fotos.map((f) => f.id),
      objectUrl
    ),
    enabled: fotos.length > 0
  })

  const docAbierto = docs.find((d) => d.id === docId)

  const abrirHito = (evidenceId: string | null) => {
    setPruebaDe(evidenceId)
    setHito(true)
  }

  if (error && !stage) {
    return (
      <PanelLayout title={t('investor.project.stages')}>
        <p role="alert" className={CARD_SHELL_EMPTY} data-testid="INV-STAGE-DETAIL-001">
          {t(claveDeError(error))}
        </p>
      </PanelLayout>
    )
  }

  const txidDelStage = anclajeVigenteDelStage(stage?.events ?? [])?.txid ?? null

  const raizDelBundle = stage?.bundle?.commitmentHash ?? null
  const anclajeDelBundle = raizDelBundle
    ? stage?.events.find((e) => e.txid && e.commitment === raizDelBundle)
    : undefined
  const txidDelBundle = anclajeDelBundle?.txid ?? null

  const txidPorEvidencia = new Map(
    (documentosDelProyecto ?? []).map((d) => [d.id, d.txid] as const)
  )
  const txidDe = (evidenceId: string) => txidPorEvidencia.get(evidenceId) ?? null

  const hitoDelStage = stage?.bundle
    ? { name: stage.name, bundleId: stage.bundle.id, raiz: stage.bundle.commitmentHash }
    : null

  const total = stages?.length ?? 0
  const visibles = fotos.slice(0, 5)

  const etiquetasDoc = etiquetasDeDocumento(t)

  const loQueDeclara = (f: (typeof fotos)[number]) => {
    const { photoTakenAt: hora, photoLatitudeE6: lat, photoLongitudeE6: lng } = f
    const datos = [
      ...(hora ? [formatHoraDeCamara(hora, locale)] : []),
      ...(lat != null && lng != null
        ? [`${formatCoordinate(lat / 1e6, locale)} / ${formatCoordinate(lng / 1e6, locale)}`]
        : [])
    ]
    return datos.length
      ? { caption: t('investor.stage.photoDeclares', { datos: datos.join(' · ') }) }
      : {}
  }

  const imagenes = fotos.flatMap((f) => {
    const url = urls?.[f.id]
    return url ? [{ url, alt: t('investor.stage.photos'), ...loQueDeclara(f) }] : []
  })

  return (
    <PanelLayout
      title={stage?.name ?? t('investor.project.stages')}
      context={
        stage
          ? t('investor.stage.number', {
              number: String(stage.sequenceOrder),
              total: String(total || stage.sequenceOrder)
            })
          : undefined
      }
      back={{
        label: t('investor.stage.back'),
        onClick: () => void navigate({ to: '/project/$projectId/progress', params: { projectId } })
      }}
    >
      <section className="flex flex-col gap-s4" data-testid="INV-STAGE-DETAIL-001">
        <div className="flex flex-wrap items-center gap-s2">
          {stage?.certifiedAt ? (
            <span className="text-body-sm text-text-muted">
              {formatMonthYear(String(stage.certifiedAt), locale)}
            </span>
          ) : null}
          <VerificationBadge
            txid={txidDelStage}
            verifiedLabel={t('status.verified')}
            pendingLabel={t('status.pending')}
          />
        </div>

        {isPending ? <Loading /> : null}

        {isPending ? null : (
          <>
            <section className="flex flex-col gap-s3">
              <h2 className="flex items-center gap-s2 text-body font-bold text-text-primary">
                <Images className="size-icon-inline text-primary" aria-hidden="true" />
                {t('investor.stage.photos')}
              </h2>
              {fotos.length ? (
                <div className="grid grid-cols-2 gap-s2">
                  {visibles.map((f, i) => (
                    <button
                      key={f.id}
                      type="button"
                      className="overflow-hidden rounded-lg bg-surface-alt"
                      aria-label={t('investor.stage.photos')}
                      onClick={() => {
                        setFotoInicial(i)
                        setGaleria(true)
                      }}
                    >
                      {urls?.[f.id] ? (
                        <img
                          src={urls[f.id]}
                          alt={t('investor.stage.photos')}
                          className="aspect-square w-full object-cover"
                          decoding="async"
                        />
                      ) : (
                        <span className="flex aspect-square items-center justify-center">
                          <Images className="size-icon-stat text-disabled" aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  ))}
                  {fotos.length > 5 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setFotoInicial(5)
                        setGaleria(true)
                      }}
                      className="flex aspect-square flex-col items-center justify-center rounded-lg bg-surface-alt text-body font-bold text-text-primary"
                    >
                      {t('investor.stage.imagesCount', { count: String(fotos.length - 5) })}
                      <span className="text-caption font-medium text-text-muted">
                        {t('investor.stage.viewAll')}
                      </span>
                    </button>
                  ) : null}
                </div>
              ) : (
                <p className="text-body-sm text-text-muted">{t('investor.stage.noPhotos')}</p>
              )}
            </section>

            <section className="flex flex-col gap-s3">
              <h2 className="flex items-center gap-s2 text-body font-bold text-text-primary">
                <FileText className="size-icon-inline text-primary" aria-hidden="true" />
                {t('investor.stage.docs')}
              </h2>
              {errorDocumentos && !documentosDelProyecto ? (
                <p role="alert" className={CARD_SHELL_EMPTY}>
                  {t(claveDeError(errorDocumentos))}
                </p>
              ) : null}
              {docs.length ? (
                docs.map((d) => (
                  <DocumentCard
                    key={d.id}
                    filename={d.originalFilename}
                    uploadedAtLabel={formatDate(String(d.uploadedAt), locale)}
                    format={formatoArchivo(d.mimeType, d.category)}
                    sha256={d.sha256Hash}
                    txid={txidDe(d.id)}
                    showHash
                    labels={etiquetasDoc}
                    onView={() => setDocId(d.id)}
                    onOpenProof={stage?.bundle ? () => abrirHito(d.id) : undefined}
                    onDownload={txidDe(d.id) ? () => void descargarEvidencia(d) : undefined}
                  />
                ))
              ) : (
                <p className="text-body-sm text-text-muted">{t('investor.stage.noDocs')}</p>
              )}
            </section>
          </>
        )}

        {stage ? <ReglasDeLaEtapa weightBps={stage.weightBps} policy={stage.policy} /> : null}

        {stage?.bundle ? (
          <PrimaryButton onClick={() => abrirHito(null)}>
            {t('investor.stage.openMilestone')}
          </PrimaryButton>
        ) : null}
      </section>

      <ImageGalleryModal
        open={galeria}
        onClose={() => setGaleria(false)}
        images={imagenes}
        initialIndex={fotoInicial}
        labels={etiquetasDeGaleria(t, 'investor.stage.photos')}
      />

      <VisorDeEvidencia
        evidencia={docAbierto}
        txid={docAbierto ? txidDe(docAbierto.id) : null}
        onClose={() => setDocId(null)}
        testId="INV-STAGE-DOCVIEW-002"
      />

      {hitoDelStage ? (
        <Dialog open={hito} onOpenChange={() => setHito(false)}>
          <DialogContent data-testid="INV-STAGE-MILESTONE-001">
            <DialogTitle className="text-h2 font-bold text-text-primary">
              {hitoDelStage.name}
            </DialogTitle>
            <PruebaDelPaquete
              paquete={bundleFiles}
              raiz={hitoDelStage.raiz}
              txid={txidDelBundle}
              evidenciaInicial={pruebaDe}
              onOpenTxid={
                txidDelBundle && anclajeDelBundle
                  ? () =>
                      setTxidModal({
                        txid: txidDelBundle,
                        at: String(anclajeDelBundle.createdAt),
                        label: hitoDelStage.name
                      })
                  : undefined
              }
            />
          </DialogContent>
        </Dialog>
      ) : null}

      {txidModal ? (
        <TxidModal
          open
          onClose={() => setTxidModal(null)}
          label={txidModal.label}
          anchoredAt={txidModal.at}
          txid={txidModal.txid}
          formatDateTime={(iso) => formatDateTime(iso, locale)}
          labels={etiquetasDeTxid(t)}
        />
      ) : null}
    </PanelLayout>
  )
}
