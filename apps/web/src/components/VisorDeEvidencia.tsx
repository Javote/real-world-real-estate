import { useQuery } from '@tanstack/react-query'
import { api } from '#/api/port'
import { archivoQueries } from '#/api/queries'
import { DocumentViewerModal } from '#/components/domain/DocumentViewerModal'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { useRegistrarApertura } from '#/lib/aperturas'
import { useObjectUrls } from '#/lib/blobUrls'
import { claveCategoriaDeDocumento } from '#/lib/investor'
import { bajarBlob } from '#/lib/stageProgress'

interface VisorDeEvidenciaProps {
  /** El documento elegido; sin él, el visor está cerrado. */
  evidencia:
    | {
        id: string
        originalFilename: string
        category: string
        mimeType: string
        uploadedAt: string | Date
      }
    | undefined
  txid: string | null
  onClose: () => void
  testId?: string
}

/** El documento en pantalla. Queda registrado como abierto recién cuando se ve. */
export function VisorDeEvidencia({ evidencia, txid, onClose, testId }: VisorDeEvidenciaProps) {
  const { t, locale } = useTranslation()
  const aUrl = useObjectUrls()

  const esPdf = evidencia?.mimeType === 'application/pdf'
  // Hay celulares que no dibujan un PDF adentro de una página: ahí queda la descarga.
  const seVeAca = !esPdf || navigator.pdfViewerEnabled
  const { data: url, isError } = useQuery({
    ...archivoQueries.url(evidencia?.id ?? '', aUrl),
    enabled: Boolean(evidencia) && seVeAca
  })

  useRegistrarApertura(
    evidencia && url ? { de: 'evidencia', id: evidencia.id, vista: 'document' } : null
  )

  return (
    <DocumentViewerModal
      open={Boolean(evidencia)}
      onClose={onClose}
      testId={testId}
      title={evidencia ? t(claveCategoriaDeDocumento(evidencia.category)) : ''}
      filename={evidencia?.originalFilename ?? ''}
      pageUrl={url ?? ''}
      esPdf={esPdf}
      aviso={
        isError
          ? t('document.loadError')
          : !seVeAca
            ? t('document.noInline')
            : url
              ? undefined
              : t('common.loading')
      }
      dateLabel={evidencia ? formatDate(String(evidencia.uploadedAt), locale) : ''}
      txid={txid}
      onDownload={
        evidencia && txid
          ? () =>
              void api
                .downloadEvidence(evidencia.id)
                .then((blob) => bajarBlob(blob, evidencia.originalFilename))
          : undefined
      }
      labels={{
        verified: t('status.verified'),
        pending: t('status.pending'),
        download: t('document.download'),
        watermark: t('document.watermark')
      }}
    />
  )
}
