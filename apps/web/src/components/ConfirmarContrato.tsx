import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { invalidaciones, invalidar } from '#/api/queries'
import type { InvestorContract } from '#/api/types'
import { DocumentoDelContrato } from '#/components/DocumentoDelContrato'
import { DocumentViewerModal } from '#/components/domain/DocumentViewerModal'
import { PrimaryButton, SecondaryButton } from '#/components/domain/PrimaryButton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '#/components/ui/dialog'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { useObjectUrls } from '#/lib/blobUrls'

interface ConfirmarContratoProps {
  contrato: Pick<InvestorContract, 'id' | 'unitReference'>
  documento: NonNullable<InvestorContract['document']>
}

/**
 * El comprador mira el PDF firmado y dice que es su contrato (SPEC-902 G3-3c). Confirma el hash de lo que
 * abrió: si el developer lo reemplazó en el medio, la API lo rechaza y hay que mirar el nuevo.
 */
export function ConfirmarContrato({ contrato, documento }: ConfirmarContratoProps) {
  const { t, locale } = useTranslation()
  const queryClient = useQueryClient()
  const aUrl = useObjectUrls()
  const [url, setUrl] = useState<string | null>(null)
  const [visto, setVisto] = useState<string | null>(null)
  const [preguntando, setPreguntando] = useState(false)
  const { sha256Hash } = documento

  const confirmar = useMutation({
    mutationFn: (hash: string) => api.confirmContractDocument(contrato.id, hash),
    onSettled: () => {
      setPreguntando(false)
      invalidar(queryClient, invalidaciones.contratoConfirmado())
    }
  })

  const listo = visto === sha256Hash

  const marcarVisto = (hash: string) => {
    setVisto(hash)
    confirmar.reset()
  }

  const ver = useMutation({
    mutationFn: async (_hash: string) => aUrl(await api.downloadContractDocument(contrato.id)),
    onSuccess: (nueva, hash) => {
      setUrl(nueva)
      marcarVisto(hash)
    }
  })

  return (
    <>
      <DocumentoDelContrato
        contrato={contrato}
        documento={documento}
        confirmado="investor.contract.document.confirmedOn"
        alBajarlo={marcarVisto}
      >
        {/* Hay celulares que no dibujan un PDF adentro de una página: ahí queda la descarga. */}
        {navigator.pdfViewerEnabled ? (
          <SecondaryButton onClick={() => ver.mutate(sha256Hash)} loading={ver.isPending}>
            {t('investor.contract.document.view')}
          </SecondaryButton>
        ) : null}
      </DocumentoDelContrato>
      {ver.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t('document.loadError')}
        </p>
      ) : null}

      {documento.confirmedAt ? null : (
        <>
          <PrimaryButton onClick={() => setPreguntando(true)} disabled={!listo}>
            {t('investor.contract.document.confirm')}
          </PrimaryButton>
          {listo ? null : (
            <p className="text-body-sm text-text-muted">
              {t('investor.contract.document.openFirst')}
            </p>
          )}
        </>
      )}
      {confirmar.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t(
            claveDeError(confirmar.error, {
              porCodigo: {
                CONTRACT_DOCUMENT_CHANGED:
                  'investor.contract.document.error.CONTRACT_DOCUMENT_CHANGED'
              },
              generica: 'investor.contract.document.error'
            })
          )}
        </p>
      ) : null}

      <DocumentViewerModal
        open={url !== null}
        onClose={() => setUrl(null)}
        title={t('contract.document.title')}
        filename={t('contract.document.filename', { unit: contrato.unitReference })}
        pageUrl={url ?? ''}
        esPdf
        dateLabel={formatDate(documento.uploadedAt, locale)}
        txid={documento.txid}
        labels={{
          verified: t('status.verified'),
          pending: t('status.pending'),
          download: t('document.download'),
          watermark: t('document.watermark')
        }}
      />

      <Dialog open={preguntando && listo} onOpenChange={setPreguntando}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-h2 font-bold text-text-primary">
              {t('investor.contract.document.confirmTitle')}
            </DialogTitle>
            <DialogDescription className="text-body text-text-secondary">
              {t('investor.contract.document.confirmBody')}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-s2">
            <SecondaryButton onClick={() => setPreguntando(false)} disabled={confirmar.isPending}>
              {t('common.cancel')}
            </SecondaryButton>
            <PrimaryButton
              onClick={() => confirmar.mutate(sha256Hash)}
              loading={confirmar.isPending}
            >
              {t('investor.contract.document.confirmSubmit')}
            </PrimaryButton>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
