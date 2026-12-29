import type { api } from '#/api/port'
import { HashChip } from '#/components/domain/HashChip'
import { VerificationBadge } from '#/components/domain/VerificationBadge'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'

type DossierArtifact = Awaited<ReturnType<typeof api.getDossier>>['artifacts'][number]

/** La firma de quien subió la evidencia: su rol y la fecha. La API la manda solo si verifica (regla 17). */
export function FirmaDeLaSubida({ firma }: { firma: DossierArtifact['uploadSignature'] }) {
  const { t, locale } = useTranslation()
  if (!firma) return null
  return (
    <span className="text-caption text-text-muted">
      {t('dossier.uploadSignature', {
        rol: t(`role.${firma.role}`),
        fecha: formatDate(firma.signedAt, locale)
      })}
    </span>
  )
}

/** Los artefactos de un dossier, cada uno con su hash y su anclaje: la misma vista para investor y notary. */
export function DossierArtifacts({
  artifacts,
  title
}: {
  artifacts: readonly DossierArtifact[]
  title: string
}) {
  const { t } = useTranslation()

  return (
    <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
      <h2 className="text-body font-bold text-text-primary">{title}</h2>

      {artifacts.length === 0 ? (
        <p className="text-body-sm text-text-muted">{t('dossier.noArtifacts')}</p>
      ) : (
        <ul className="flex flex-col gap-s2">
          {artifacts.map((a) => (
            <li
              key={`${a.kind}-${a.referenceId}`}
              className="flex items-center gap-s2 rounded-lg bg-surface-alt p-s2"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body-sm text-text-secondary">{a.label}</span>
                <FirmaDeLaSubida firma={a.uploadSignature} />
              </span>
              {a.sha256 ? (
                <HashChip
                  hash={a.sha256}
                  copyLabel={t('hash.copy')}
                  copiedLabel={t('hash.copied')}
                />
              ) : null}
              <VerificationBadge
                txid={a.txid}
                verifiedLabel={t('status.verified')}
                pendingLabel={t('status.pending')}
              />
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
