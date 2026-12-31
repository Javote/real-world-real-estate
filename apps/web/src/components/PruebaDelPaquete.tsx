import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { evidenciaQueries } from '#/api/queries'
import type { BundleFiles } from '#/api/types'
import { HashChip } from '#/components/domain/HashChip'
import { Loading } from '#/components/domain/Loading'
import { MerkleRootProof } from '#/components/domain/MerkleRootProof'
import { useTranslation } from '#/i18n/useTranslation'
import { useRegistrarApertura } from '#/lib/aperturas'

interface PruebaDelPaqueteProps {
  /** El paquete con sus archivos, cuando llegó: sin él no hay camino Merkle que pedir. */
  paquete: BundleFiles | undefined
  /** El paquete no se pudo bajar. */
  conError?: boolean
  /** La raíz que se conoce antes de que llegue el paquete. */
  raiz?: string
  txid: string | null
  /** El archivo cuya prueba se pidió desde afuera: se abre apenas llega el paquete. */
  evidenciaInicial?: string | null
  onOpenTxid?: (() => void) | undefined
}

/** La prueba de un paquete de evidencia: archivos, raíz, TXID y el camino del archivo elegido. */
export function PruebaDelPaquete({
  paquete,
  conError = false,
  raiz = '',
  txid,
  evidenciaInicial = null,
  onOpenTxid
}: PruebaDelPaqueteProps) {
  const { t } = useTranslation()
  const [elegida, setElegida] = useState(evidenciaInicial)

  const archivo = paquete?.files.find((f) => f.evidenceId === elegida)
  const { data: prueba, isError } = useQuery({
    ...evidenciaQueries.prueba(paquete?.bundleId ?? '', archivo?.sha256Hash ?? ''),
    enabled: Boolean(archivo)
  })

  useRegistrarApertura(
    archivo && prueba ? { de: 'evidencia', id: archivo.evidenceId, vista: 'proof' } : null
  )

  const noSeAbrio = (
    <p role="status" className="text-body-sm text-danger">
      {t('merkle.proofError')}
    </p>
  )

  const camino = prueba ? (
    <div className="flex flex-col items-start gap-s2">
      <span className="text-label font-bold uppercase text-text-muted">
        {t('merkle.proofPath')}
      </span>
      {prueba.proof.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t('merkle.singleFile')}</p>
      ) : null}
      {prueba.proof.map((paso, i) => (
        <HashChip
          key={`${paso.sibling}-${i}`}
          hash={paso.sibling}
          copyLabel={t('hash.copy')}
          copiedLabel={t('hash.copied')}
        />
      ))}
    </div>
  ) : isError ? (
    noSeAbrio
  ) : (
    <Loading />
  )

  // Sin el paquete ni una raíz que ya se conozca, todavía no se sabe si hay raíz: "Sin raíz" sería falso.
  if (!paquete && !raiz) return conError ? noSeAbrio : <Loading />

  return (
    <MerkleRootProof
      testId="INV-MERKLE-PROOF-002"
      merkleRoot={paquete?.merkleRoot ?? raiz}
      txid={txid}
      onOpenTxid={onOpenTxid}
      pruebaAbierta={archivo ? { id: archivo.evidenceId, contenido: camino } : undefined}
      {...(paquete
        ? {
            archivos: paquete.files.map((f) => ({
              id: f.evidenceId,
              nombre: f.filename ?? f.sha256Hash,
              sha256: f.sha256Hash
            })),
            onOpenArchivo: ({ id }) => setElegida(id)
          }
        : {})}
      labels={{
        rootLabel: t('merkle.root'),
        txidLabel: t('hash.txidLabel'),
        filesLabel: t('merkle.files'),
        verified: t('status.verified'),
        pending: t('status.pending'),
        pendingRoot: t('merkle.pendingRoot'),
        openProof: t('merkle.openProof'),
        copy: t('hash.copy'),
        copied: t('hash.copied')
      }}
    />
  )
}
