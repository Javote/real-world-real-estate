import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { esAR as t } from '#/i18n/dictionary'
import { LocaleProvider } from '#/i18n/useTranslation'
import { AbrirDisputa } from './AbrirDisputa'

type Disputa = Awaited<ReturnType<typeof api.openDispute>>

const ETAPAS = [
  { id: 's1', name: 'Excavación', sequenceOrder: 1 },
  { id: 's2', name: 'Estructura', sequenceOrder: 2 }
]

function montar(etapas = ETAPAS) {
  const queryClient = new QueryClient()
  const invalidar = vi.spyOn(queryClient, 'invalidateQueries')
  render(
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <AbrirDisputa projectId="p1" etapas={etapas} />
      </LocaleProvider>
    </QueryClientProvider>
  )
  return invalidar
}

const abrir = () => fireEvent.click(screen.getByTestId('DISPUTE-OPEN'))
const enviar = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: t['dispute.open.submit'] })
const completar = (motivo: string) => {
  fireEvent.change(screen.getByLabelText(t['dispute.open.stage']), { target: { value: 's2' } })
  fireEvent.change(screen.getByLabelText(t['dispute.open.reason']), { target: { value: motivo } })
}

describe('AbrirDisputa (SPEC-902 G1-5a)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('sin etapas todavía no se puede abrir', () => {
    montar([])
    expect(screen.getByTestId<HTMLButtonElement>('DISPUTE-OPEN').disabled).toBe(true)
  })

  it('pide una etapa y un motivo que no sea solo espacios', () => {
    montar()
    abrir()
    expect(enviar().disabled).toBe(true)
    completar('   ')
    expect(enviar().disabled).toBe(true)
    completar('No corresponde')
    expect(enviar().disabled).toBe(false)
  })

  it('la registra, refresca las disputas del proyecto y dice quién la resuelve', async () => {
    const registrar = vi.spyOn(api, 'openDispute').mockResolvedValue({} as Disputa)
    const invalidar = montar()
    abrir()
    completar('  No corresponde ')
    fireEvent.click(enviar())

    expect((await screen.findByRole('status')).textContent).toBe(t['dispute.open.done'])
    expect(registrar).toHaveBeenCalledWith({ stageId: 's2', reason: 'No corresponde' })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['disputa', 'p1'] })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('otra disputa empieza de cero', async () => {
    vi.spyOn(api, 'openDispute').mockResolvedValue({} as Disputa)
    montar()
    abrir()
    completar('No corresponde')
    fireEvent.click(enviar())
    await screen.findByRole('status')

    abrir()
    expect(screen.queryByText(t['dispute.open.done'])).toBeNull()
    expect(screen.getByLabelText<HTMLTextAreaElement>(t['dispute.open.reason']).value).toBe('')
  })

  it.each([
    [500, t['dispute.open.error']],
    [403, t['error.forbidden']]
  ])('un %i se dice y no se pierde lo escrito', async (status, aviso) => {
    vi.spyOn(api, 'openDispute').mockRejectedValue(new ApiError(status, 'x'))
    montar()
    abrir()
    completar('No corresponde')
    fireEvent.click(enviar())

    expect((await screen.findByRole('alert')).textContent).toBe(aviso)
    expect(screen.getByLabelText<HTMLTextAreaElement>(t['dispute.open.reason']).value).toBe(
      'No corresponde'
    )
  })

  it('cancelar cierra sin registrar', async () => {
    const registrar = vi.spyOn(api, 'openDispute')
    montar()
    abrir()
    fireEvent.click(screen.getByRole('button', { name: t['common.cancel'] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(registrar).not.toHaveBeenCalled()
  })
})
