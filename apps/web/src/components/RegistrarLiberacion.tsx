import type { StageState } from '@plataforma/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { invalidaciones, invalidar } from '#/api/queries'
import type { DeveloperContract } from '#/api/types'
import { NumberInput } from '#/components/domain/NumberInput'
import { PrimaryButton, SecondaryButton } from '#/components/domain/PrimaryButton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '#/components/ui/dialog'
import { formatCurrency } from '#/i18n/format'
import { useTranslation } from '#/i18n/useTranslation'
import { majorToMinor, minorToMajor } from '#/lib/money'

interface RegistrarLiberacionProps {
  projectId: string
  contrato: DeveloperContract
  etapas: readonly { sequenceOrder: number; state: StageState }[]
}

/**
 * Registra la liberación de la próxima etapa certificada (SPEC-902, decisión 10). Propone el monto que
 * le toca por su peso, sin pasarse de lo que queda del contrato; no mueve plata.
 */
export function RegistrarLiberacion({ projectId, contrato, etapas }: RegistrarLiberacionProps) {
  const { t } = useTranslation()
  const [abierto, setAbierto] = useState(false)

  const certificadas = new Set(
    etapas.filter((e) => e.state === 'Completed').map((e) => e.sequenceOrder)
  )
  const proxima = contrato.schedule.find(
    (e) => e.release === null && certificadas.has(e.stageNumber)
  )
  const disponible = contrato.schedule.reduce(
    (resto, e) => resto - (e.release?.amountMinorUnits ?? 0),
    contrato.totalMinorUnits
  )
  if (!proxima || disponible <= 0) return null

  const cerrar = () => setAbierto(false)

  return (
    <>
      <SecondaryButton testId="DEV-RELEASE-EXECUTE-002" onClick={() => setAbierto(true)}>
        {t('contract.release.action', { number: String(proxima.stageNumber) })}
      </SecondaryButton>
      <Dialog open={abierto} onOpenChange={cerrar}>
        <DialogContent>
          <Formulario
            projectId={projectId}
            contractId={contrato.id}
            currency={contrato.currency}
            etapa={proxima.stageNumber}
            previsto={proxima.amountMinorUnits}
            disponible={disponible}
            onCerrar={cerrar}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}

interface FormularioProps {
  projectId: string
  contractId: string
  currency: string
  etapa: number
  previsto: number
  disponible: number
  onCerrar: () => void
}

function Formulario({
  projectId,
  contractId,
  currency,
  etapa,
  previsto,
  disponible,
  onCerrar
}: FormularioProps) {
  const { t, locale } = useTranslation()
  const queryClient = useQueryClient()
  const [monto, setMonto] = useState<number | null>(minorToMajor(Math.min(previsto, disponible)))

  const registrar = useMutation({
    mutationFn: (amountMinorUnits: number) =>
      api.releasePayment(contractId, etapa, amountMinorUnits),
    onSuccess: () => {
      invalidar(queryClient, invalidaciones.liberacionRegistrada(projectId))
      onCerrar()
    }
  })

  const importe = (minorUnits: number) => formatCurrency(minorUnits, currency, locale)
  const montoMinor = majorToMinor(monto)
  const seExcede = montoMinor !== null && montoMinor > disponible
  const error =
    monto !== null && montoMinor === null
      ? t('developer.invite.amountInvalid')
      : seExcede
        ? t('contract.release.exceeds', { amount: importe(disponible) })
        : undefined

  return (
    <form
      noValidate
      className="flex flex-col gap-s4"
      onSubmit={(e) => {
        e.preventDefault()
        if (montoMinor) registrar.mutate(montoMinor)
      }}
    >
      <DialogHeader>
        <DialogTitle className="text-h2 font-bold text-text-primary">
          {t('contract.release.action', { number: String(etapa) })}
        </DialogTitle>
        <DialogDescription className="text-body text-text-secondary">
          {t('contract.release.helper')}
        </DialogDescription>
      </DialogHeader>

      <NumberInput
        id="release-amount"
        label={t('developer.invite.amount', { currency })}
        value={monto}
        onChange={setMonto}
        min={0}
        step={0.01}
        {...(error ? { error } : {})}
        stepUpLabel={t('developer.invite.amountUp')}
        stepDownLabel={t('developer.invite.amountDown')}
        disabled={registrar.isPending}
      />
      {montoMinor !== previsto ? (
        <p className="text-body-sm text-text-muted">
          {t('contract.schedule.planned', { amount: importe(previsto) })}
        </p>
      ) : null}

      {registrar.isError ? (
        <p className="text-body-sm text-danger" role="alert">
          {t(
            claveDeError(registrar.error, {
              porCodigo: {
                STAGE_NOT_CERTIFIED: 'contract.release.error.STAGE_NOT_CERTIFIED',
                RELEASE_EXCEEDS_CONTRACT: 'contract.release.error.RELEASE_EXCEEDS_CONTRACT'
              },
              generica: 'contract.release.error'
            })
          )}
        </p>
      ) : null}

      <div className="flex justify-end gap-s2">
        <SecondaryButton onClick={onCerrar} disabled={registrar.isPending}>
          {t('common.cancel')}
        </SecondaryButton>
        <PrimaryButton
          type="submit"
          disabled={!montoMinor || seExcede}
          loading={registrar.isPending}
        >
          {registrar.isPending ? t('contract.release.sending') : t('contract.release.submit')}
        </PrimaryButton>
      </div>
    </form>
  )
}
