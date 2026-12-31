import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { esAR as t } from '#/i18n/dictionary'
import { LocaleProvider } from '#/i18n/useTranslation'
import { DisputasDeLaEtapa } from './DisputasDeLaEtapa'

type Disputas = Awaited<ReturnType<typeof api.listOpenDisputes>>

const disputa = (id: string, stageId: string, reason: string) => ({
  id,
  stageId,
  reason,
  createdAt: '2026-12-20T12:00:00.000Z'
})

function montar(disputas: object[] | Error) {
  const listar = vi.spyOn(api, 'listOpenDisputes')
  if (disputas instanceof Error) listar.mockRejectedValue(disputas)
  else listar.mockResolvedValue(disputas as Disputas)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidar = vi.spyOn(queryClient, 'invalidateQueries')
  render(
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <DisputasDeLaEtapa projectId="p1" stageId="s1" />
      </LocaleProvider>
    </QueryClientProvider>
  )
  return { listar, invalidar }
}

async function abrirResolucion() {
  fireEvent.click(await screen.findByRole('button', { name: t['dispute.resolve.action'] }))
  return screen.getByRole<HTMLButtonElement>('button', { name: t['dispute.resolve.submit'] })
}
const completar = (desenlace: string, detalle: string) => {
  fireEvent.change(screen.getByLabelText(t['dispute.resolve.outcome']), {
    target: { value: desenlace }
  })
  fireEvent.change(screen.getByLabelText(t['dispute.resolve.resolution']), {
    target: { value: detalle }
  })
}

describe('DisputasDeLaEtapa (SPEC-902 G1-5b)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('muestra solo las de su etapa, con su fecha y su motivo', async () => {
    montar([disputa('d1', 's1', 'Falta el acta'), disputa('d2', 's2', 'De otra etapa')])

    const lista = await screen.findByTestId('DISPUTE-LIST')
    expect(lista.textContent).toContain('Falta el acta')
    expect(lista.textContent).toContain('2026')
    expect(lista.textContent).not.toContain('De otra etapa')
  })

  it('sin disputas en la etapa no ocupa lugar', async () => {
    const { listar } = montar([disputa('d2', 's2', 'De otra etapa')])
    await waitFor(() => expect(listar).toHaveBeenCalledWith('p1'))
    expect(screen.queryByTestId('DISPUTE-LIST')).toBeNull()
  })

  it('si no se pudieron cargar lo dice: no pasa por "sin disputas"', async () => {
    montar(new ApiError(500, 'boom'))
    expect((await screen.findByRole('alert')).textContent).toBe(t['dispute.list.error'])
  })

  it('resolver pide un resultado y un detalle, y refresca las disputas del proyecto', async () => {
    const resolver = vi
      .spyOn(api, 'resolveDispute')
      .mockResolvedValue({} as Awaited<ReturnType<typeof api.resolveDispute>>)
    const { invalidar } = montar([disputa('d1', 's1', 'Falta el acta')])

    const enviar = await abrirResolucion()
    expect(enviar.disabled).toBe(true)
    completar('ReInspectionAgreed', '  ')
    expect(enviar.disabled).toBe(true)
    completar('ReInspectionAgreed', ' Se vuelve a medir ')
    fireEvent.click(enviar)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(resolver).toHaveBeenCalledWith({
      id: 'd1',
      outcome: 'ReInspectionAgreed',
      resolution: 'Se vuelve a medir'
    })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['disputa', 'p1'] })
  })

  it.each([
    ['REFUND_WITHOUT_RELEASE', t['dispute.resolve.error.REFUND_WITHOUT_RELEASE']],
    ['DISPUTE_ALREADY_RESOLVED', t['dispute.resolve.error.DISPUTE_ALREADY_RESOLVED']],
    ['OTRO', t['dispute.resolve.error']]
  ])('un 409 %s se nombra y el formulario queda abierto', async (code, aviso) => {
    vi.spyOn(api, 'resolveDispute').mockRejectedValue(new ApiError(409, code, { code }))
    montar([disputa('d1', 's1', 'Falta el acta')])

    const enviar = await abrirResolucion()
    completar('RefundAgreed', 'Se devuelve')
    fireEvent.click(enviar)

    expect((await screen.findByRole('alert')).textContent).toBe(aviso)
  })

  it('cancelar cierra sin resolver', async () => {
    const resolver = vi.spyOn(api, 'resolveDispute')
    montar([disputa('d1', 's1', 'Falta el acta')])

    await abrirResolucion()
    fireEvent.click(screen.getByRole('button', { name: t['common.cancel'] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(resolver).not.toHaveBeenCalled()
  })
})
