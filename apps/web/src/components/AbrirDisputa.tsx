import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { claveDeError } from '#/api/claveDeError'
import { api } from '#/api/port'
import { invalidaciones, invalidar } from '#/api/queries'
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
import { useTranslation } from '#/i18n/useTranslation'

interface AbrirDisputaProps {
  projectId: string
  etapas: readonly { id: string; name: string; sequenceOrder: number }[]
}

/** Una de las partes deja asentado que no está de acuerdo con una etapa (SPEC-902 G1-5a). */
export function AbrirDisputa({ projectId, etapas }: AbrirDisputaProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [abierto, setAbierto] = useState(false)
  const [stageId, setStageId] = useState('')
  const [motivo, setMotivo] = useState('')
  const reason = motivo.trim()

  const abrir = useMutation({
    mutationFn: () => api.openDispute({ stageId, reason }),
    onSuccess: () => {
      invalidar(queryClient, invalidaciones.disputaCambiada(projectId))
      setAbierto(false)
    }
  })

  const empezar = () => {
    setStageId('')
    setMotivo('')
    abrir.reset()
    setAbierto(true)
  }
  const cerrar = () => setAbierto(false)

  return (
    <div className="flex flex-col gap-s2">
      <SecondaryButton testId="DISPUTE-OPEN" onClick={empezar} disabled={etapas.length === 0}>
        {t('dispute.open.action')}
      </SecondaryButton>
      {abrir.isSuccess ? (
        <p className="text-body-sm text-text-secondary" role="status">
          {t('dispute.open.done')}
        </p>
      ) : null}

      <Dialog open={abierto} onOpenChange={cerrar}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-h2 font-bold text-text-primary">
              {t('dispute.open.action')}
            </DialogTitle>
            <DialogDescription className="text-body text-text-secondary">
              {t('dispute.open.helper')}
            </DialogDescription>
          </DialogHeader>

          <SelectDropdown
            id="dispute-stage"
            label={t('dispute.open.stage')}
            value={stageId}
            onChange={setStageId}
            options={etapas.map((e) => ({ value: e.id, label: `${e.sequenceOrder}. ${e.name}` }))}
            placeholder={t('dispute.open.stagePlaceholder')}
            disabled={abrir.isPending}
          />
          <TextArea
            id="dispute-reason"
            label={t('dispute.open.reason')}
            value={motivo}
            onChange={setMotivo}
            maxLength={2000}
            disabled={abrir.isPending}
          />

          {abrir.isError ? (
            <p className="text-body-sm text-danger" role="alert">
              {t(claveDeError(abrir.error, { generica: 'dispute.open.error' }))}
            </p>
          ) : null}

          <div className="flex justify-end gap-s2">
            <SecondaryButton onClick={cerrar} disabled={abrir.isPending}>
              {t('common.cancel')}
            </SecondaryButton>
            <PrimaryButton
              onClick={() => abrir.mutate()}
              disabled={stageId === '' || reason === ''}
              loading={abrir.isPending}
            >
              {t('dispute.open.submit')}
            </PrimaryButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
