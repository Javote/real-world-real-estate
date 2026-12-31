import type { ReactNode } from 'react'
import { HashChip } from './HashChip'
import { VerificationBadge } from './VerificationBadge'

interface ArchivoDelBundle {
  id: string
  nombre: string
  sha256: string
}

interface MerkleRootProofProps {
  merkleRoot: string
  txid: string | null
  archivos?: ArchivoDelBundle[]
  /** La prueba del archivo elegido: se dibuja debajo de él. */
  pruebaAbierta?: { id: string; contenido: ReactNode } | undefined
  onOpenTxid?: () => void
  onOpenArchivo?: (archivo: ArchivoDelBundle) => void
  testId?: string
  labels: {
    rootLabel: string
    txidLabel: string
    filesLabel: string
    verified: string
    pending: string
    pendingRoot?: string
    openProof: string
    copy: string
    copied: string
  }
}

export function MerkleRootProof({
  merkleRoot,
  txid,
  archivos,
  pruebaAbierta,
  onOpenTxid,
  onOpenArchivo,
  testId,
  labels
}: MerkleRootProofProps) {
  return (
    <section className="flex flex-col gap-s3" data-testid={testId}>
      {archivos?.length ? (
        <div className="flex flex-col gap-s2">
          <span className="text-label font-bold uppercase text-text-muted">
            {labels.filesLabel}
          </span>
          <ul className="flex flex-col gap-s2">
            {archivos.map((archivo) => (
              <li
                key={archivo.id}
                className="flex min-w-0 flex-col gap-s2 rounded-lg bg-surface-alt p-s3"
              >
                <span className="truncate text-body font-medium text-text-primary">
                  {archivo.nombre}
                </span>
                <div className="flex flex-wrap items-center gap-s2">
                  <VerificationBadge
                    txid={txid}
                    verifiedLabel={labels.verified}
                    pendingLabel={labels.pending}
                  />
                  <HashChip
                    hash={archivo.sha256}
                    {...(onOpenArchivo ? { onOpenDetail: () => onOpenArchivo(archivo) } : {})}
                    copyLabel={labels.copy}
                    copiedLabel={labels.copied}
                  />
                  {onOpenArchivo ? (
                    <button
                      type="button"
                      onClick={() => onOpenArchivo(archivo)}
                      className="ml-auto text-body-sm font-medium text-primary underline underline-offset-2"
                    >
                      {labels.openProof}
                    </button>
                  ) : null}
                </div>
                {pruebaAbierta?.id === archivo.id ? pruebaAbierta.contenido : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-col gap-s1">
        <span className="text-label font-bold uppercase text-text-muted">{labels.rootLabel}</span>
        {merkleRoot ? (
          <HashChip hash={merkleRoot} copyLabel={labels.copy} copiedLabel={labels.copied} />
        ) : (
          <span className="text-body-sm text-pending">{labels.pendingRoot ?? labels.pending}</span>
        )}
      </div>

      <div className="flex flex-col gap-s1">
        <span className="text-label font-bold uppercase text-text-muted">{labels.txidLabel}</span>
        {txid ? (
          <HashChip
            hash={txid}
            {...(onOpenTxid ? { onOpenDetail: onOpenTxid } : {})}
            copyLabel={labels.copy}
            copiedLabel={labels.copied}
          />
        ) : (
          <span className="text-body-sm text-pending">{labels.pending}</span>
        )}
      </div>
    </section>
  )
}
