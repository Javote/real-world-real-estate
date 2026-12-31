import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { api } from '#/api/port'
import type { ContractDocument } from '#/api/types'
import { HashChip } from '#/components/domain/HashChip'
import { SecondaryButton } from '#/components/domain/PrimaryButton'
import { VerificationBadge } from '#/components/domain/VerificationBadge'
import type { TranslationKey } from '#/i18n/dictionary'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { bajarBlob } from '#/lib/stageProgress'

interface DocumentoDelContratoProps {
  contrato: { id: string; unitReference: string }
  documento: ContractDocument
  /** Cómo se dice que el comprador lo confirmó: a él o al developer. */
  confirmado: TranslationKey
  /** De dónde lo baja: el notario tiene su propia ruta. */
  bajar?: (contractId: string) => Promise<Blob>
  /** Con el hash que se mostraba al pedirlo. */
  alBajarlo?: (sha256Hash: string) => void
  /** Los demás botones, al lado de "Descargar". */
  children?: ReactNode
}

/** El PDF firmado de un contrato. Se ancla cuando el comprador lo confirma: hasta ahí, "Pendiente" (regla 17). */
export function DocumentoDelContrato({
  contrato,
  documento,
  confirmado,
  bajar = api.downloadContractDocument,
  alBajarlo,
  children
}: DocumentoDelContratoProps) {
  const { t, locale } = useTranslation()

  const descargar = useMutation({
    mutationFn: async (_hash: string) =>
      bajarBlob(
        await bajar(contrato.id),
        t('contract.document.filename', { unit: contrato.unitReference })
      ),
    onSuccess: (_, hash) => alBajarlo?.(hash)
  })

  return (
    <>
      <p className="text-caption text-text-muted">
        {t('contract.document.uploadedOn', { date: formatDate(documento.uploadedAt, locale) })}
      </p>
      {documento.confirmedAt ? (
        <p className="text-body-sm text-text-secondary">
          {t(confirmado, { date: formatDate(documento.confirmedAt, locale) })}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-s2">
        <VerificationBadge
          txid={documento.txid}
          verifiedLabel={t('developer.contracts.anchoredBadge')}
          pendingLabel={t('developer.contracts.pendingBadge')}
        />
        <HashChip
          hash={documento.sha256Hash}
          label={t('contract.document.hash')}
          copyLabel={t('hash.copy')}
          copiedLabel={t('hash.copied')}
        />
        {documento.txid ? (
          <HashChip
            hash={documento.txid}
            label={t('developer.contracts.txidLabel')}
            copyLabel={t('hash.copy')}
            copiedLabel={t('hash.copied')}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-s2">
        <SecondaryButton
          onClick={() => descargar.mutate(documento.sha256Hash)}
          loading={descargar.isPending}
        >
          {t('contract.document.download')}
        </SecondaryButton>
        {children}
      </div>
      {descargar.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t('contract.document.downloadError')}
        </p>
      ) : null}
    </>
  )
}
