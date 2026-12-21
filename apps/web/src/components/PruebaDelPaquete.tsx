import { useState } from 'react'
import { api } from '#/api/port'
import type { BundleFiles, MerkleProof } from '#/api/types'
import { HashChip } from '#/components/domain/HashChip'
import { MerkleRootProof } from '#/components/domain/MerkleRootProof'
import { useTranslation } from '#/i18n/useTranslation'
import { useRegistrarApertura } from '#/lib/aperturas'

interface PruebaDelPaqueteProps {
  /** El paquete con sus archivos, cuando llegó: sin él no hay camino Merkle que pedir. */
  paquete: BundleFiles | undefined
  /** La raíz que se conoce antes de que llegue el paquete. */
  raiz?: string
  txid: string | null
  onOpenTxid?: (() => void) | undefined
}

/** La prueba de un paquete de evidencia: raíz, TXID, archivos y el camino del archivo elegido. */
export function PruebaDelPaquete({ paquete, raiz = '', txid, onOpenTxid }: PruebaDelPaqueteProps) {
  const { t } = useTranslation()
  const [prueba, setPrueba] = useState<(MerkleProof & { evidenceId: string }) | null>(null)

  useRegistrarApertura(prueba && { de: 'evidencia', id: prueba.evidenceId, vista: 'proof' })

  return (
    <>
      <MerkleRootProof
        testId="INV-MERKLE-PROOF-002"
        merkleRoot={paquete?.merkleRoot ?? raiz}
        txid={txid}
        onOpenTxid={onOpenTxid}
        {...(paquete
          ? {
              archivos: paquete.files.map((f) => ({
                id: f.evidenceId,
                nombre: f.filename ?? f.sha256Hash,
                sha256: f.sha256Hash
              })),
              onOpenArchivo: (archivo) => {
                void api
                  .getMerkleProof(paquete.bundleId, archivo.sha256)
                  .then((p) => setPrueba({ ...p, evidenceId: archivo.id }))
              }
            }
          : {})}
        labels={{
          rootLabel: t('merkle.root'),
          txidLabel: t('hash.txidLabel'),
          filesLabel: t('merkle.files'),
          pending: t('status.pending'),
          pendingRoot: t('merkle.pendingRoot'),
          copy: t('hash.copy'),
          copied: t('hash.copied')
        }}
      />
      {prueba ? (
        <div className="flex flex-col gap-s2">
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
      ) : null}
    </>
  )
}
