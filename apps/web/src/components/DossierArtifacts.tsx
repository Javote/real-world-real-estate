import type { api } from '#/api/port'
import { HashChip } from '#/components/domain/HashChip'
import { VerificationBadge } from '#/components/domain/VerificationBadge'
import type { TranslationKey } from '#/i18n/dictionary'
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

/** Los artefactos, cada uno con su hash y su anclaje. */
export function ListaDeArtefactos({
  artifacts,
  vacio = 'dossier.noArtifacts'
}: {
  artifacts: readonly DossierArtifact[]
  vacio?: TranslationKey
}) {
  const { t } = useTranslation()
  if (artifacts.length === 0) return <p className="text-body-sm text-text-muted">{t(vacio)}</p>

  return (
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
            <HashChip hash={a.sha256} copyLabel={t('hash.copy')} copiedLabel={t('hash.copied')} />
          ) : null}
          <VerificationBadge
            txid={a.txid}
            verifiedLabel={t('status.verified')}
            pendingLabel={t('status.pending')}
          />
        </li>
      ))}
    </ul>
  )
}

/** Los artefactos de un dossier en una tarjeta: la vista del investor y la del link público. */
export function DossierArtifacts({
  artifacts,
  title
}: {
  artifacts: readonly DossierArtifact[]
  title: string
}) {
  return (
    <article className={cn('flex flex-col gap-s3', CARD_SHELL)}>
      <h2 className="text-body font-bold text-text-primary">{title}</h2>
      <ListaDeArtefactos artifacts={artifacts} />
    </article>
  )
}
