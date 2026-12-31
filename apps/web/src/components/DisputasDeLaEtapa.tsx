import type { DisputeOutcome } from '@plataforma/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { disputaQueries, invalidaciones, invalidar } from '#/api/queries'
import { PrimaryButton, SecondaryButton } from '#/components/domain/PrimaryButton'
import { SelectDropdown } from '#/components/domain/SelectDropdown'
import { TextArea } from '#/components/domain/TextArea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '#/components/ui/dialog'
import type { TranslationKey } from '#/i18n/dictionary'
import { formatDate } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { CARD_SHELL } from '#/lib/cardShell'
import { cn } from '#/lib/cn'

const DESENLACES: Record<DisputeOutcome, TranslationKey> = {
  ReInspectionAgreed: 'dispute.outcome.ReInspectionAgreed',
  RefundAgreed: 'dispute.outcome.RefundAgreed',
  Dismissed: 'dispute.outcome.Dismissed'
}

interface DisputasDeLaEtapaProps {
  projectId: string
  stageId: string
}

/** Las disputas abiertas de una etapa, para que el certifier las resuelva (SPEC-902 G1-5b). */
export function DisputasDeLaEtapa({ projectId, stageId }: DisputasDeLaEtapaProps) {
  const { t, locale } = useTranslation()
  const [resolviendo, setResolviendo] = useState<string | null>(null)
  const { data, isError } = useQuery(disputaQueries.abiertas(projectId))

  const abiertas = data?.filter((d) => d.stageId === stageId) ?? []
  if (!isError && abiertas.length === 0) return null

  const cerrar = () => setResolviendo(null)

  return (
    <article className={cn('flex flex-col gap-s3', CARD_SHELL)} data-testid="DISPUTE-LIST">
      <h3 className="text-body font-bold text-text-primary">{t('dispute.list.title')}</h3>
      {isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t('dispute.list.error')}
        </p>
      ) : null}
      <ul className="flex flex-col gap-s3">
        {abiertas.map((d) => (
          <li key={d.id} className="flex flex-col gap-s2 rounded-lg bg-surface-alt p-s3">
            <span className="text-caption text-text-muted">
              {t('dispute.list.openedOn', { date: formatDate(String(d.createdAt), locale) })}
            </span>
            <p className="whitespace-pre-line break-words text-body-sm text-text-primary">
              {d.reason}
            </p>
            <SecondaryButton onClick={() => setResolviendo(d.id)}>
              {t('dispute.resolve.action')}
            </SecondaryButton>
          </li>
        ))}
      </ul>

      <Dialog open={resolviendo !== null} onOpenChange={cerrar}>
        <DialogContent>
          {resolviendo ? (
            <Resolver id={resolviendo} projectId={projectId} onCerrar={cerrar} />
          ) : null}
        </DialogContent>
      </Dialog>
    </article>
  )
}

function Resolver({
  id,
  projectId,
  onCerrar
}: {
  id: string
  projectId: string
  onCerrar: () => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [desenlace, setDesenlace] = useState('')
  const [texto, setTexto] = useState('')
  const resolution = texto.trim()

  const resolver = useMutation({
    mutationFn: () => api.resolveDispute({ id, outcome: desenlace as DisputeOutcome, resolution }),
    onSuccess: () => {
      invalidar(queryClient, invalidaciones.disputaCambiada(projectId))
      onCerrar()
    }
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-h2 font-bold text-text-primary">
          {t('dispute.resolve.action')}
        </DialogTitle>
        <DialogDescription className="text-body text-text-secondary">
          {t('dispute.resolve.helper')}
        </DialogDescription>
      </DialogHeader>

      <SelectDropdown
        id="dispute-outcome"
        label={t('dispute.resolve.outcome')}
        value={desenlace}
        onChange={setDesenlace}
        options={Object.entries(DESENLACES).map(([value, clave]) => ({ value, label: t(clave) }))}
        placeholder={t('dispute.resolve.outcomePlaceholder')}
        disabled={resolver.isPending}
      />
      <TextArea
        id="dispute-resolution"
        label={t('dispute.resolve.resolution')}
        value={texto}
        onChange={setTexto}
        maxLength={2000}
        disabled={resolver.isPending}
      />

      {resolver.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t(
            claveDeError(resolver.error, {
              porCodigo: {
                DISPUTE_ALREADY_RESOLVED: 'dispute.resolve.error.DISPUTE_ALREADY_RESOLVED',
                REFUND_WITHOUT_RELEASE: 'dispute.resolve.error.REFUND_WITHOUT_RELEASE'
              },
              generica: 'dispute.resolve.error'
            })
          )}
        </p>
      ) : null}

      <div className="flex justify-end gap-s2">
        <SecondaryButton onClick={onCerrar} disabled={resolver.isPending}>
          {t('common.cancel')}
        </SecondaryButton>
        <PrimaryButton
          onClick={() => resolver.mutate()}
          disabled={desenlace === '' || resolution === ''}
          loading={resolver.isPending}
        >
          {t('dispute.resolve.submit')}
        </PrimaryButton>
      </div>
    </>
  )
}
