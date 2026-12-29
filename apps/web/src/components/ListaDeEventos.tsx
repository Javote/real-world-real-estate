import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import type { AuditEvent } from '#/api/types'
import {
  type ActorRole,
  type AuditCategory,
  AuditEventCard
} from '#/components/domain/AuditEventCard'
import { Loading } from '#/components/domain/Loading'
import { TxidModal } from '#/components/domain/TxidModal'
import { formatDateTime } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL_EMPTY } from '#/lib/cardShell'
import { etiquetasDeTxid } from '#/lib/etiquetas'

function rolDe(role: string | null): ActorRole {
  if (role === 'verifier') return 'certifier'
  if (role === 'notary') return 'notary'
  if (role === 'buyer') return 'investor'
  return 'developer'
}

interface ListaDeEventosProps {
  eventos: AuditEvent[] | undefined
  error: Error | null
  vacio: string
  /** Sin esto las tarjetas van sin categoría. */
  categoriaDe?: (action: string) => AuditCategory
  modalTestId: string
}

export function ListaDeEventos({
  eventos,
  error,
  vacio,
  categoriaDe,
  modalTestId
}: ListaDeEventosProps) {
  const { t, locale } = useTranslation()
  const [verTxid, setVerTxid] = useState<{ txid: string; label: string; at: string } | null>(null)

  if (!eventos) {
    return error ? (
      <p role="alert" className={CARD_SHELL_EMPTY}>
        {t(claveDeError(error))}
      </p>
    ) : (
      <Loading />
    )
  }

  if (!eventos.length) return <p className={CARD_SHELL_EMPTY}>{vacio}</p>

  return (
    <>
      {eventos.map((e) => {
        const txid = e.metadataJson
          ? ((JSON.parse(e.metadataJson) as { txid?: string | null }).txid ?? null)
          : null
        const categoria = categoriaDe?.(e.action)
        const label = t(`audit.action.${e.action}`) ?? e.action

        return (
          <AuditEventCard
            key={e.id}
            timestampLabel={formatDateTime(e.createdAt, locale)}
            title={label}
            {...(categoria
              ? { category: { key: categoria, label: t(`audit.category.${categoria}`) } }
              : {})}
            actor={{
              role: rolDe(e.actorRole),
              roleLabel: t(`role.${e.actorRole ?? 'developer'}`),
              name: e.actorName ?? t('developer.audit.system')
            }}
            txid={txid}
            labels={{ copy: t('hash.copy'), copied: t('hash.copied') }}
            onOpenProof={txid ? () => setVerTxid({ txid, label, at: e.createdAt }) : undefined}
          />
        )
      })}

      {verTxid ? (
        <TxidModal
          open
          testId={modalTestId}
          onClose={() => setVerTxid(null)}
          label={verTxid.label}
          anchoredAt={verTxid.at}
          txid={verTxid.txid}
          formatDateTime={(iso) => formatDateTime(iso, locale)}
          labels={etiquetasDeTxid(t)}
        />
      ) : null}
    </>
  )
}
