import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { esAR } from '#/i18n/dictionary'
import { autenticarComo, DEVELOPER_USER, montarRuta } from './-test-mount'
import { Route } from './developer.project.$projectId.contracts'

const t = esAR

type Contrato = Awaited<ReturnType<typeof api.listProjectContracts>>[number]

const TXID = 'a'.repeat(64)

const contrato = (over: Partial<Record<keyof Contrato, unknown>> = {}): Contrato =>
  ({
    id: 'c1',
    totalMinorUnits: 15_000_000,
    currency: 'USD',
    signedAt: Date.parse('2026-08-15T12:00:00Z'),
    unitId: 'u1',
    unitReference: 'Torre A · 4B',
    unitStatus: 'sold',
    investorName: 'Ana Inversora',
    txid: TXID,
    commitment: null,
    document: null,
    schedule: [
      { stageNumber: 1, amountMinorUnits: 5_000_000, release: null },
      { stageNumber: 2, amountMinorUnits: 10_000_000, release: null }
    ],
    ...over
  }) as unknown as Contrato

const montar = () =>
  montarRuta(
    Route.options.component as () => React.ReactElement,
    '/developer/project/$projectId/contracts',
    ['/developer/project/$projectId'],
    '/developer/project/p1/contracts'
  )

function preparar(contratos: Contrato[] | 'cargando', proyecto = true) {
  autenticarComo(DEVELOPER_USER)
  vi.spyOn(api, 'getDeveloperProject').mockImplementation(() =>
    proyecto
      ? Promise.resolve({ name: 'Torre Alpine' } as unknown as Awaited<
          ReturnType<typeof api.getDeveloperProject>
        >)
      : new Promise(() => {})
  )
  vi.spyOn(api, 'listProjectStages').mockResolvedValue([
    { sequenceOrder: 1, state: 'Completed' },
    { sequenceOrder: 2, state: 'InProgress' }
  ] as Awaited<ReturnType<typeof api.listProjectStages>>)
  vi.spyOn(api, 'listOpenDisputes').mockResolvedValue([])
  return vi
    .spyOn(api, 'listProjectContracts')
    .mockImplementation(() =>
      contratos === 'cargando' ? new Promise(() => {}) : Promise.resolve(contratos)
    )
}

describe('/developer/project/$projectId/contracts', () => {
  afterEach(() => vi.restoreAllMocks())

  it('mientras carga no hay tarjetas ni el vacío definitivo, y falta el contexto del proyecto', async () => {
    preparar('cargando', false)
    montar()

    const lista = await screen.findByTestId('DEV-CONTRACTS-LIST-001')
    expect(within(lista).queryByRole('article')).toBeNull()
    expect(screen.queryByText(t['developer.contracts.empty'])).toBeNull()
    expect(screen.queryByText('Torre Alpine')).toBeNull()
  })

  it('si los contratos no llegan dice el error, y ningún contador dice cero', async () => {
    preparar([])
    vi.spyOn(api, 'listProjectContracts').mockRejectedValue(new ApiError(500, 'no'))
    montar()

    const lista = await screen.findByTestId('DEV-CONTRACTS-LIST-001')
    expect((await within(lista).findByRole('alert')).textContent).toBe(t['error.generic'])
    expect(screen.queryByText(t['developer.contracts.empty'])).toBeNull()
    expect(screen.getAllByText(t['panel.emptyValue'])).toHaveLength(3)
  })

  it('si las etapas no llegan dice el error en lugar de ofrecer una disputa sin etapas', async () => {
    preparar([contrato()])
    vi.spyOn(api, 'listProjectStages').mockRejectedValue(new ApiError(500, 'no'))
    montar()

    expect((await screen.findByRole('alert')).textContent).toBe(t['error.generic'])
    expect(screen.queryByTestId('DISPUTE-OPEN')).toBeNull()
  })

  it('sin contratos: mensaje de vacío, nombre del proyecto como contexto', async () => {
    preparar([])
    montar()

    await screen.findByText(t['developer.contracts.empty'])
    await screen.findByText('Torre Alpine')
    expect(screen.queryByText(t['contract.schedule.note'])).toBeNull()
  })

  it('contrato firmado y anclado: fecha de firma, badge anclado y chip del TXID', async () => {
    const pedir = preparar([contrato()])
    montar()

    const lista = await screen.findByTestId('DEV-CONTRACTS-LIST-001')
    await waitFor(() => expect(lista.textContent).toContain('Ana Inversora'))
    expect(pedir).toHaveBeenCalledWith('p1')
    expect(lista.textContent).toContain('Torre A · 4B')
    expect(lista.textContent).toContain(t['developer.contracts.anchoredBadge'])
    expect(lista.textContent).not.toContain(t['developer.contracts.unsigned'])
    expect(lista.textContent).toContain(t['unitStatus.sold'])
    expect(within(lista).getByRole('button', { name: new RegExp(t['hash.copy']) })).toBeTruthy()
  })

  it('contrato sin firmar y sin TXID: "sin firmar", pendiente y sin chip (regla 17)', async () => {
    preparar([contrato({ signedAt: null, txid: null, unitStatus: 'reserved' })])
    montar()

    const lista = await screen.findByTestId('DEV-CONTRACTS-LIST-001')
    await waitFor(() => expect(lista.textContent).toContain(t['developer.contracts.unsigned']))
    expect(lista.textContent).toContain(t['developer.contracts.pendingBadge'])
    expect(lista.textContent).not.toContain(t['developer.contracts.anchoredBadge'])
    expect(within(lista).queryByRole('button', { name: new RegExp(t['hash.copy']) })).toBeNull()
  })

  it('cada contrato trae su cronograma, y la pantalla aclara que el pago va por fuera (D-070)', async () => {
    preparar([contrato(), contrato({ id: 'c2', investorName: 'Beto Inversor', currency: 'ARS' })])
    montar()

    const cronogramas = await screen.findAllByTestId('CONTRACT-SCHEDULE')
    expect(cronogramas).toHaveLength(2)
    expect(cronogramas[0]?.textContent).toMatch(/Etapa 1.*US\$\s?50\.000.*Etapa 2.*US\$\s?100\.000/)
    expect(cronogramas[1]?.textContent).toMatch(/Etapa 1\$\s?50\.000/)
    expect(screen.getByText(t['contract.schedule.note'])).toBeTruthy()
  })

  it('cada contrato ofrece registrar la liberación de su próxima etapa certificada', async () => {
    const release = { id: 'r1', amountMinorUnits: 5_000_000, txid: TXID }
    preparar([
      contrato(),
      contrato({
        id: 'c2',
        schedule: [
          { stageNumber: 1, amountMinorUnits: 5_000_000, release },
          { stageNumber: 2, amountMinorUnits: 10_000_000, release: null }
        ]
      })
    ])
    montar()

    const botones = await screen.findAllByTestId('DEV-RELEASE-EXECUTE-002')
    expect(botones.map((b) => b.textContent)).toEqual(['Registrar liberación de la etapa 1'])
  })

  it('mientras no se sabe el estado de las etapas no ofrece liberar', async () => {
    preparar([contrato()])
    vi.spyOn(api, 'listProjectStages').mockReturnValue(new Promise(() => {}))
    montar()

    await screen.findByTestId('CONTRACT-SCHEDULE')
    expect(screen.queryByTestId('DEV-RELEASE-EXECUTE-002')).toBeNull()
  })

  it('mientras no sabe cuántas etapas están en disputa no dice cero', async () => {
    preparar([contrato()])
    const listar = vi.spyOn(api, 'listOpenDisputes').mockReturnValue(new Promise(() => {}))
    montar()

    const etiqueta = await screen.findByText(t['developer.contracts.disputed'])
    expect(etiqueta.parentElement?.textContent).toMatch(/^—/)
    expect(listar).toHaveBeenCalledWith('p1')
  })

  it('dos reclamos sobre la misma etapa son una etapa en disputa', async () => {
    preparar([contrato()])
    vi.spyOn(api, 'listOpenDisputes').mockResolvedValue([
      { id: 'd1', stageId: 's1' },
      { id: 'd2', stageId: 's1' },
      { id: 'd3', stageId: 's2' }
    ] as Awaited<ReturnType<typeof api.listOpenDisputes>>)
    montar()

    const etiqueta = await screen.findByText(t['developer.contracts.disputed'])
    await waitFor(() => expect(etiqueta.parentElement?.textContent).toMatch(/^2/))
  })

  it('el botón de volver lleva al detalle del proyecto', async () => {
    preparar([])
    const router = montar()
    await screen.findByText(t['developer.contracts.empty'])

    fireEvent.click(screen.getByRole('button', { name: t['nav.back'] }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/developer/project/p1'))
  })
})
