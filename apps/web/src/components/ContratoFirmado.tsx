import { EVIDENCE_MAX_FILE_MB } from '@plataforma/shared/evidence-rules'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { invalidaciones, invalidar } from '#/api/queries'
import type { DeveloperContract } from '#/api/types'
import { FileDropzone } from '#/components/domain/FileDropzone'
import { HashChip } from '#/components/domain/HashChip'
import { PrimaryButton, SecondaryButton } from '#/components/domain/PrimaryButton'
import { VerificationBadge } from '#/components/domain/VerificationBadge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '#/components/ui/dialog'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { bajarBlob } from '#/lib/stageProgress'

interface ContratoFirmadoProps {
  projectId: string
  contrato: Pick<DeveloperContract, 'id' | 'unitReference' | 'document'>
}

/**
 * El PDF que las dos partes firmaron fuera de la plataforma (SPEC-902 G3-3b): su hash, la descarga y la
 * subida. Todavía no se ancla, así que es "Pendiente" (regla 3).
 */
export function ContratoFirmado({ projectId, contrato }: ContratoFirmadoProps) {
  const { t, locale } = useTranslation()
  const [abierto, setAbierto] = useState(false)
  const cerrar = () => setAbierto(false)
  const { document: documento } = contrato
  const accion = t(documento ? 'contract.document.replace' : 'contract.document.upload')

  const descargar = useMutation({
    mutationFn: async () =>
      bajarBlob(
        await api.downloadContractDocument(contrato.id),
        t('contract.document.filename', { unit: contrato.unitReference })
      )
  })

  return (
    <section
      className="flex flex-col gap-s2 border-border border-t pt-s2"
      data-testid="DEV-CONTRACT-DOCUMENT-001"
    >
      <h3 className="text-body font-medium text-text-primary">{t('contract.document.title')}</h3>
      {documento ? (
        <>
          <p className="text-caption text-text-muted">
            {t('contract.document.uploadedOn', { date: formatDate(documento.uploadedAt, locale) })}
          </p>
          <div className="flex flex-wrap items-center gap-s2">
            <VerificationBadge
              txid={null}
              verifiedLabel={t('developer.contracts.anchoredBadge')}
              pendingLabel={t('developer.contracts.pendingBadge')}
            />
            <HashChip
              hash={documento.sha256Hash}
              label={t('contract.document.hash')}
              copyLabel={t('hash.copy')}
              copiedLabel={t('hash.copied')}
            />
          </div>
        </>
      ) : (
        <p className="text-body-sm text-text-muted">{t('contract.document.missing')}</p>
      )}

      <div className="flex flex-wrap gap-s2">
        {documento ? (
          <SecondaryButton onClick={() => descargar.mutate()} loading={descargar.isPending}>
            {t('contract.document.download')}
          </SecondaryButton>
        ) : null}
        <SecondaryButton onClick={() => setAbierto(true)}>{accion}</SecondaryButton>
      </div>
      {descargar.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t('contract.document.downloadError')}
        </p>
      ) : null}

      <Dialog open={abierto} onOpenChange={cerrar}>
        <DialogContent>
          <Formulario
            projectId={projectId}
            contractId={contrato.id}
            accion={accion}
            onCerrar={cerrar}
          />
        </DialogContent>
      </Dialog>
    </section>
  )
}

interface FormularioProps {
  projectId: string
  contractId: string
  accion: string
  onCerrar: () => void
}

function Formulario({ projectId, contractId, accion, onCerrar }: FormularioProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [archivos, setArchivos] = useState<File[]>([])
  const [archivo] = archivos

  const subir = useMutation({
    mutationFn: (elegido: File) => api.uploadContractDocument(contractId, elegido),
    onSuccess: () => {
      invalidar(queryClient, invalidaciones.documentoDelContratoSubido(projectId))
      onCerrar()
    }
  })

  return (
    <form
      noValidate
      className="flex flex-col gap-s4"
      onSubmit={(e) => {
        e.preventDefault()
        if (archivo) subir.mutate(archivo)
      }}
    >
      <DialogHeader>
        <DialogTitle className="text-h2 font-bold text-text-primary">{accion}</DialogTitle>
        <DialogDescription className="text-body text-text-secondary">
          {t('contract.document.helper')}
        </DialogDescription>
      </DialogHeader>

      <FileDropzone
        files={archivos}
        onChange={setArchivos}
        maxFiles={1}
        allowedMime={['application/pdf']}
        disabled={subir.isPending}
        labels={{
          primary: t('contract.document.dropzone'),
          secondary: t('contract.document.dropzoneHint'),
          remove: t('developer.upload.remove'),
          rejected: (name, motivo) =>
            t(`contract.document.rejected.${motivo}`, { name, max: String(EVIDENCE_MAX_FILE_MB) })
        }}
      />

      {subir.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t(
            claveDeError(subir.error, {
              porCodigo: {
                CONTRACT_DOCUMENT_CONFIRMED: 'contract.document.error.CONTRACT_DOCUMENT_CONFIRMED'
              },
              generica: 'contract.document.error'
            })
          )}
        </p>
      ) : null}

      <div className="flex justify-end gap-s2">
        <SecondaryButton onClick={onCerrar} disabled={subir.isPending}>
          {t('common.cancel')}
        </SecondaryButton>
        <PrimaryButton type="submit" disabled={!archivo} loading={subir.isPending}>
          {subir.isPending ? t('contract.document.sending') : accion}
        </PrimaryButton>
      </div>
    </form>
  )
}
