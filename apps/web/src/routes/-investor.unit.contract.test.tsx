import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { esAR } from '#/i18n/dictionary'
import { autenticarComo, INVESTOR_USER, montarRuta } from './-test-mount'
import { Route } from './investor.unit.$unitId.contract'

const t = esAR

type Contrato = Awaited<ReturnType<typeof api.getInvestorContract>>
type Liberacion = Awaited<ReturnType<typeof api.listContractReleases>>[number]

const TXID = 'c'.repeat(64)

const contrato = (over: Partial<Record<keyof Contrato, unknown>> = {}): Contrato =>
  ({
    id: 'c1',
    totalMinorUnits: 15000000,
    currency: 'USD',
    signedAt: Date.parse('2026-08-15T12:00:00Z'),
    investorId: 'u-inv',
    unitReference: 'Torre A · 4B',
    document: null,
    schedule: [
      { stageNumber: 1, amountMinorUnits: 5000000, release: null },
      { stageNumber: 2, amountMinorUnits: 10000000, release: null }
    ],
    ...over
  }) as unknown as Contrato

const liberacion = (over: Partial<Record<keyof Liberacion, unknown>> = {}): Liberacion =>
  ({
    id: 'r1',
    stageNumber: 2,
    amountMinorUnits: 500000,
    releasedAt: Date.parse('2026-09-01T12:00:00Z'),
    commitment: null,
    txid: TXID,
    anchorStatus: 'Confirmed',
    ...over
  }) as unknown as Liberacion

const montar = () =>
  montarRuta(
    Route.options.component as () => React.ReactElement,
    '/investor/unit/$unitId/contract',
    ['/investor/unit/$unitId'],
    '/investor/unit/u1/contract'
  )

function preparar(opciones: {
  contrato?: Contrato | Error | 'cargando'
  releases?: Liberacion[]
  unidad?: 'ok' | 'error'
}) {
  autenticarComo(INVESTOR_USER)
  vi.spyOn(api, 'getInvestorUnit').mockImplementation(() =>
    opciones.unidad === 'error'
      ? Promise.reject(new ApiError(500, 'boom'))
      : Promise.resolve({
          unitReference: 'Torre A · 4B',
          projectId: 'p1',
          stages: [{ stageId: 's1', name: 'Excavación', sequenceOrder: 1 }]
        } as unknown as Awaited<ReturnType<typeof api.getInvestorUnit>>)
  )
  const c = opciones.contrato ?? contrato()
  vi.spyOn(api, 'getInvestorContract').mockImplementation(() =>
    c === 'cargando'
      ? new Promise(() => {})
      : c instanceof Error
        ? Promise.reject(c)
        : Promise.resolve(c)
  )
  return vi.spyOn(api, 'listContractReleases').mockResolvedValue(opciones.releases ?? [])
}

describe('/investor/unit/$unitId/contract', () => {
  afterEach(() => vi.restoreAllMocks())

  it('INV-CONTRACT-VIEW-001: contrato firmado — monto, fecha de firma y referencia de la unidad', async () => {
    preparar({ releases: [] })
    montar()

    await screen.findByText(t['investor.contract.summary'])
    const vista = screen.getByTestId('INV-CONTRACT-VIEW-001')
    expect(vista.textContent).toContain(t['investor.contract.total'])
    expect(vista.textContent).toContain('150.000')
    expect(vista.textContent).toContain('2026')
    expect(vista.textContent).not.toContain(t['investor.contract.unsigned'])
    await screen.findByText('Torre A · 4B')
  })

  it('muestra cuánto le toca a cada etapa, y aclara que el pago va por fuera (D-070)', async () => {
    preparar({ releases: [] })
    montar()

    const cronograma = await screen.findByTestId('CONTRACT-SCHEDULE')
    expect(cronograma.textContent).toMatch(/Etapa 1.*US\$\s?50\.000.*Etapa 2.*US\$\s?100\.000/)
    expect(screen.getByText(t['contract.schedule.note'])).toBeTruthy()
  })

  it('sin el PDF firmado dice que falta, y no ofrece confirmar nada', async () => {
    preparar({ releases: [] })
    montar()

    const seccion = await screen.findByTestId('INV-CONTRACT-CONFIRM-003')
    expect(seccion.textContent).toContain(t['investor.contract.document.missing'])
    expect(within(seccion).queryByRole('button')).toBeNull()
  })

  it('INV-CONTRACT-CONFIRM-003: con el PDF firmado ofrece verlo y confirmarlo', async () => {
    preparar({
      releases: [],
      contrato: contrato({
        document: {
          sha256Hash: 'd'.repeat(64),
          uploadedAt: '2026-12-30T12:00:00.000Z',
          confirmedAt: null,
          txid: null
        }
      })
    })
    montar()

    const seccion = await screen.findByTestId('INV-CONTRACT-CONFIRM-003')
    expect(
      within(seccion).getByRole('button', { name: t['investor.contract.document.confirm'] })
    ).toBeTruthy()
  })

  it('el comprador puede abrir una disputa sobre una etapa de su unidad', async () => {
    preparar({ releases: [] })
    montar()

    fireEvent.click(await screen.findByTestId('DISPUTE-OPEN'))
    expect(screen.getByRole('option', { name: '1. Excavación' })).toBeTruthy()
  })

  it('sin la unidad no ofrece abrir una disputa: no hay etapas que elegir', async () => {
    preparar({ releases: [], unidad: 'error' })
    montar()

    await screen.findByText(t['investor.contract.summary'])
    expect(screen.queryByTestId('DISPUTE-OPEN')).toBeNull()
  })

  it('contrato sin firmar — dice "sin fecha de firma"', async () => {
    preparar({ contrato: contrato({ signedAt: null }) })
    montar()

    await screen.findByText(t['investor.contract.unsigned'])
  })

  it('sin contrato todavía (404) — mensaje de ausencia, sin resumen', async () => {
    preparar({ contrato: new ApiError(404, 'no hay contrato') })
    montar()

    await screen.findByText(t['investor.contract.missing'])
    expect(screen.queryByText(t['investor.contract.summary'])).toBeNull()
  })

  it('el 404 tiene botón de volver a la unidad', async () => {
    preparar({ contrato: new ApiError(404, 'no hay contrato') })
    const router = montar()
    await screen.findByText(t['investor.contract.missing'])

    fireEvent.click(screen.getByRole('button', { name: t['nav.back'] }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/investor/unit/u1'))
  })

  it('con contrato, el botón de volver también lleva a la unidad', async () => {
    preparar({ releases: [] })
    const router = montar()
    await screen.findByText(t['investor.contract.summary'])

    fireEvent.click(screen.getByRole('button', { name: t['nav.back'] }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/investor/unit/u1'))
  })

  it('sin permiso (403) — muestra el error de acceso', async () => {
    preparar({ contrato: new ApiError(403, 'no') })
    montar()

    await screen.findByText(t['error.forbidden'])
    expect(screen.queryByText(t['investor.contract.summary'])).toBeNull()
  })

  it('si el contrato no llega (500) dice el error, y no deja las liberaciones cargando', async () => {
    preparar({ contrato: new ApiError(500, 'boom'), unidad: 'error' })
    montar()

    expect((await screen.findByRole('alert')).textContent).toBe(t['error.generic'])
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByTestId('INV-RELEASES-LIST-002')).toBeNull()
  })

  it('si la unidad no llega, el contrato se ve igual y se dice el error', async () => {
    preparar({ unidad: 'error' })
    montar()

    await screen.findByText(t['investor.contract.summary'])
    expect((await screen.findByRole('alert')).textContent).toBe(t['error.generic'])
  })

  it('si las liberaciones no llegan dice el error, no que no hay ninguna', async () => {
    preparar({})
    vi.spyOn(api, 'listContractReleases').mockRejectedValue(new ApiError(500, 'boom'))
    montar()

    const seccion = await screen.findByTestId('INV-RELEASES-LIST-002')
    expect((await within(seccion).findByRole('alert')).textContent).toBe(t['error.generic'])
    expect(screen.queryByText(t['investor.contract.emptyReleases'])).toBeNull()
  })

  it('mientras el contrato carga no hay resumen, cronograma ni liberaciones', async () => {
    preparar({ contrato: 'cargando' })
    montar()

    await screen.findByRole('status')
    expect(screen.queryByTestId('CONTRACT-SCHEDULE')).toBeNull()
    expect(screen.queryByTestId('INV-RELEASES-LIST-002')).toBeNull()
  })

  it('sin liberaciones muestra el vacío del cronograma', async () => {
    preparar({ releases: [] })
    montar()

    await screen.findByText(t['investor.contract.emptyReleases'])
  })

  it('pide las liberaciones del contrato por su id', async () => {
    const pedir = preparar({ releases: [] })
    montar()

    await screen.findByText(t['investor.contract.emptyReleases'])
    expect(pedir).toHaveBeenCalledWith('c1')
  })

  it('INV-RELEASES-LIST-002: una liberación anclada abre el modal de su TXID', async () => {
    preparar({ releases: [liberacion()] })
    montar()

    const lista = await screen.findByTestId('INV-RELEASES-LIST-002')
    await waitFor(() => expect(lista.textContent).toContain(`${t['investor.contract.stage']} 2`))
    expect(lista.textContent).toContain('5.000')
    expect(screen.queryByTestId('INV-TXID-MODAL-001')).toBeNull()

    fireEvent.click(await screen.findByRole('button', { name: /cccccc/ }))

    const modal = await screen.findByTestId('INV-TXID-MODAL-001')
    expect(modal.textContent).toContain(`${t['investor.contract.stage']} 2`)
  })

  it('el modal del TXID se cierra con Escape', async () => {
    preparar({ releases: [liberacion()] })
    montar()

    fireEvent.click(await screen.findByRole('button', { name: /cccccc/ }))
    await screen.findByTestId('INV-TXID-MODAL-001')

    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByTestId('INV-TXID-MODAL-001')).toBeNull())
  })

  it('una liberación sin TXID figura como pendiente y no ofrece modal (regla 17)', async () => {
    preparar({ releases: [liberacion({ txid: null, anchorStatus: null })] })
    montar()

    const lista = await screen.findByTestId('INV-RELEASES-LIST-002')
    await waitFor(() => expect(lista.textContent).toContain(t['status.pending']))
    expect(screen.queryByRole('button', { name: /cccccc/ })).toBeNull()
    expect(screen.queryByTestId('INV-TXID-MODAL-001')).toBeNull()
  })
})
