import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import type { DeveloperContract, PaymentAttestation } from '#/api/types'
import { esAR as t } from '#/i18n/dictionary'
import { LocaleProvider } from '#/i18n/useTranslation'
import { RegistrarLiberacion } from './RegistrarLiberacion'

type Etapa = DeveloperContract['schedule'][number]

const liberada = (amountMinorUnits: number): Etapa['release'] => ({
  id: 'r1',
  amountMinorUnits,
  releasedAt: Date.parse('2026-12-01T12:00:00Z'),
  commitment: null,
  txid: null,
  anchorStatus: 'Pending'
})

const CRONOGRAMA: Etapa[] = [
  { stageNumber: 1, amountMinorUnits: 2_500_000, release: null },
  { stageNumber: 2, amountMinorUnits: 7_500_000, release: null }
]

function montar(schedule = CRONOGRAMA, certificadas = [1]) {
  const queryClient = new QueryClient()
  const invalidar = vi.spyOn(queryClient, 'invalidateQueries')
  const contrato = { id: 'c1', totalMinorUnits: 10_000_000, currency: 'USD', schedule }
  render(
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <RegistrarLiberacion
          projectId="p1"
          contrato={contrato as DeveloperContract}
          etapas={[1, 2].map((sequenceOrder) => ({
            sequenceOrder,
            state: certificadas.includes(sequenceOrder) ? 'Completed' : 'InProgress'
          }))}
        />
      </LocaleProvider>
    </QueryClientProvider>
  )
  return invalidar
}

const boton = () => screen.queryByTestId('DEV-RELEASE-EXECUTE-002')
const abrir = () => {
  fireEvent.click(screen.getByTestId('DEV-RELEASE-EXECUTE-002'))
  return screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Monto (USD)' })
}
const enviar = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: t['contract.release.submit'] })
const falla = (status: number, code: string) =>
  vi.spyOn(api, 'releasePayment').mockRejectedValue(new ApiError(status, code, { code }))

describe('RegistrarLiberacion (SPEC-902 G1-4c)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('ofrece la primera etapa certificada sin liberar', () => {
    montar([{ ...CRONOGRAMA[0]!, release: liberada(2_500_000) }, CRONOGRAMA[1]!], [1, 2])
    expect(boton()?.textContent).toContain('etapa 2')
  })

  it.each([
    ['ninguna etapa certificada', CRONOGRAMA, []],
    [
      'las certificadas ya se liberaron',
      [{ ...CRONOGRAMA[0]!, release: liberada(2_500_000) }, CRONOGRAMA[1]!],
      [1]
    ],
    [
      'el total ya está liberado',
      [{ ...CRONOGRAMA[0]!, release: liberada(10_000_000) }, CRONOGRAMA[1]!],
      [1, 2]
    ]
  ])('sin botón: %s', (_caso, schedule, certificadas) => {
    montar(schedule, certificadas)
    expect(boton()).toBeNull()
  })

  it('propone el monto de la etapa, lo registra en unidades mínimas y refresca el proyecto', async () => {
    const registrar = vi.spyOn(api, 'releasePayment').mockResolvedValue({} as PaymentAttestation)
    const invalidar = montar()

    expect(abrir().value).toBe('25000')
    expect(screen.queryByText(/^Previsto/)).toBeNull()
    fireEvent.click(enviar())

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(registrar).toHaveBeenCalledWith('c1', 1, 2_500_000)
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['proyecto', 'p1'] })
  })

  it('con otro monto muestra también el previsto (decisión 10)', async () => {
    const registrar = vi.spyOn(api, 'releasePayment').mockResolvedValue({} as PaymentAttestation)
    montar()

    fireEvent.change(abrir(), { target: { value: '20000.5' } })
    expect(screen.getByText(/^Previsto:.*25\.000/)).toBeTruthy()
    fireEvent.click(enviar())

    await waitFor(() => expect(registrar).toHaveBeenCalledWith('c1', 1, 2_000_050))
  })

  it('no propone más de lo que queda del contrato', () => {
    montar([{ ...CRONOGRAMA[0]!, release: liberada(4_000_000) }, CRONOGRAMA[1]!], [1, 2])
    expect(abrir().value).toBe('60000')
    expect(screen.getByText(/^Previsto:.*75\.000/)).toBeTruthy()
  })

  it.each([
    ['vacío', '', null],
    ['cero', '0', null],
    ['más de dos decimales', '1.234', t['developer.invite.amountInvalid']],
    ['más que lo que queda', '100000.01', 'Supera lo que queda del contrato']
  ])('no envía un monto inválido: %s', (_caso, value, aviso) => {
    const registrar = vi.spyOn(api, 'releasePayment')
    montar()

    const campo = abrir()
    fireEvent.change(campo, { target: { value } })
    expect(enviar().disabled).toBe(true)
    fireEvent.submit(campo.closest('form')!)
    expect(registrar).not.toHaveBeenCalled()
    if (aviso) expect(screen.getByText(new RegExp(aviso))).toBeTruthy()
  })

  it('mientras registra no se puede tocar el monto ni enviar dos veces', async () => {
    vi.spyOn(api, 'releasePayment').mockReturnValue(new Promise(() => {}))
    montar()

    const campo = abrir()
    fireEvent.click(enviar())
    const enviando = await screen.findByRole<HTMLButtonElement>('button', {
      name: t['contract.release.sending']
    })
    expect(enviando.disabled).toBe(true)
    expect(campo.disabled).toBe(true)
  })

  it.each([
    [409, 'STAGE_NOT_CERTIFIED', t['contract.release.error.STAGE_NOT_CERTIFIED']],
    [409, 'RELEASE_EXCEEDS_CONTRACT', t['contract.release.error.RELEASE_EXCEEDS_CONTRACT']],
    [500, 'INTERNAL', t['contract.release.error']]
  ])('un %i %s se nombra y el formulario queda abierto', async (status, code, aviso) => {
    falla(status, code)
    montar()

    abrir()
    fireEvent.click(enviar())
    expect((await screen.findByRole('alert')).textContent).toBe(aviso)
  })

  it('cancelar cierra sin registrar', () => {
    const registrar = vi.spyOn(api, 'releasePayment')
    montar()

    abrir()
    fireEvent.click(screen.getByRole('button', { name: t['common.cancel'] }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(registrar).not.toHaveBeenCalled()
  })
})
