import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import type { ProgressRow } from '#/api/types'
import { esAR, type TranslationKey } from '#/i18n/dictionary'
import { formatMonthYear } from '#/i18n/format'
import { autenticarComo, DEVELOPER_USER, montarRuta } from './-test-mount'
import { Route } from './developer.progress'

const t = (clave: TranslationKey) => esAR[clave]

const fila = (sobre: Partial<ProgressRow>): ProgressRow => ({
  stageId: 's1',
  stageName: 'Cimentación',
  sequenceOrder: 1,
  state: 'Pending',
  weightBps: 1000,
  policy: null,
  certifiedAt: null,
  projectId: 'p1',
  projectName: 'Torre A',
  estimatedDelivery: null,
  observationNote: null,
  noticeIds: [],
  ...sobre
})

const TORRE_A: ProgressRow[] = [
  fila({
    stageId: 'a1',
    stageName: 'Permisos',
    sequenceOrder: 1,
    state: 'Completed',
    certifiedAt: '2026-03-10T12:00:00.000Z',
    estimatedDelivery: '2027-06-15T12:00:00.000Z'
  }),
  fila({
    stageId: 'a2',
    stageName: 'Estructura',
    sequenceOrder: 2,
    state: 'InProgress',
    estimatedDelivery: '2027-06-15T12:00:00.000Z'
  }),
  fila({
    stageId: 'a3',
    stageName: 'Instalaciones',
    sequenceOrder: 3,
    state: 'Observed',
    estimatedDelivery: '2027-06-15T12:00:00.000Z'
  }),
  fila({
    stageId: 'a4',
    stageName: 'Terminaciones',
    sequenceOrder: 4,
    state: 'Pending',
    estimatedDelivery: '2027-06-15T12:00:00.000Z'
  })
]

const TORRE_B: ProgressRow[] = [
  fila({
    stageId: 'b1',
    stageName: 'Proyecto',
    projectId: 'p2',
    projectName: 'Torre B',
    state: 'Pending'
  })
]

describe('/developer/progress', () => {
  afterEach(() => vi.restoreAllMocks())

  it('mientras carga muestra el estado de carga y no el vacío', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockReturnValue(new Promise(() => {}))
    montarRuta(Route, '/developer/progress')

    const lista = await screen.findByTestId('DEV-PROGRESS-001')
    expect(within(lista).getByRole('status')).toBeTruthy()
    expect(screen.queryByText(t('developer.progress.empty'))).toBeNull()
  })

  it('si las etapas no llegan dice el error, y los contadores no dicen cero', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockRejectedValue(new ApiError(500, 'no'))
    montarRuta(Route, '/developer/progress')

    const lista = await screen.findByTestId('DEV-PROGRESS-001')
    expect((await within(lista).findByRole('alert')).textContent).toBe(t('error.generic'))
    expect(screen.getAllByText(t('panel.emptyValue'))).toHaveLength(3)
    expect(screen.queryByText(t('developer.progress.empty'))).toBeNull()
  })

  it('sin etapas muestra el vacío y ninguna sección de observadas', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue([])
    montarRuta(Route, '/developer/progress')

    await screen.findByText(t('developer.progress.empty'))
    expect(screen.queryByTestId('DEV-PROGRESS-RESUME')).toBeNull()
  })

  it('cuenta las etapas completadas, en curso (incluida la observada) y pendientes de todos los proyectos', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue([...TORRE_A, ...TORRE_B])
    montarRuta(Route, '/developer/progress')

    await screen.findByText('Torre B', { selector: 'h2' })
    const resumen = document.querySelector('section.grid-cols-3')
    expect(resumen?.textContent).toBe(
      `1${t('developer.progress.completed')}2${t('developer.progress.inProgress')}2${t('developer.progress.pending')}`
    )
  })

  it('cada proyecto lleva su avance general, su etapa actual, su entrega y el detalle por etapa', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue([...TORRE_A, ...TORRE_B])
    montarRuta(Route, '/developer/progress')

    const lista = await screen.findByTestId('DEV-PROGRESS-001')
    await within(lista).findByText('Torre A')
    const [barraA, barraB] = within(lista).getAllByRole('progressbar')
    expect(barraA.getAttribute('aria-valuenow')).toBe('25')
    expect(barraB.getAttribute('aria-valuenow')).toBe('0')

    expect(within(lista).getByText('Etapa 2: Estructura')).toBeTruthy()
    expect(
      within(lista).getByText(
        `Finalización: ${formatMonthYear('2027-06-15T12:00:00.000Z', 'es-AR')}`
      )
    ).toBeTruthy()
    expect(
      within(lista).getByText(`Etapa 1/4 · ${formatMonthYear('2026-03-10T12:00:00.000Z', 'es-AR')}`)
    ).toBeTruthy()
    expect(within(lista).getByText('Etapa 4/4')).toBeTruthy()
    expect(within(lista).queryByText(/Etapa 1: Proyecto/)).toBeNull()
    expect(within(lista).getAllByText(/Finalización/)).toHaveLength(1)

    expect(within(lista).getByText(t('stage.state.Completed'))).toBeTruthy()
    expect(within(lista).getByText(t('stage.state.InProgress'))).toBeTruthy()
    expect(within(lista).getByText(t('stage.state.Observed'))).toBeTruthy()
    expect(within(lista).getAllByText(t('stage.state.Pending'))).toHaveLength(2)
  })

  it('DEV-PROGRESS-RESUME: una etapa observada aparece aparte y "Reanudar" la pasa a `InProgress`', async () => {
    autenticarComo(DEVELOPER_USER)
    const listar = vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue(TORRE_A)
    const reanudar = vi.spyOn(api, 'setMilestoneState').mockResolvedValue({} as never)
    montarRuta(Route, '/developer/progress')

    const seccion = await screen.findByTestId('DEV-PROGRESS-RESUME')
    expect(within(seccion).getByText('Torre A · Instalaciones')).toBeTruthy()
    expect(within(seccion).getByText(t('status.observed'))).toBeTruthy()

    await userEvent.click(within(seccion).getByTestId('DEV-PROGRESS-RESUME-BTN'))

    expect(reanudar).toHaveBeenCalledWith('a3', 'InProgress')
    await vi.waitFor(() => expect(listar).toHaveBeenCalledTimes(2))
  })

  it('la nota del certifier va con su etapa observada (SPEC-902 G0-4)', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue([
      fila({ state: 'Observed', observationNote: 'Falta el acta de la losa' })
    ])
    montarRuta(Route, '/developer/progress')

    const seccion = await screen.findByTestId('DEV-PROGRESS-RESUME')
    expect(
      within(seccion).getByText(
        t('developer.progress.observationNote').replace('{note}', 'Falta el acta de la losa')
      )
    ).toBeTruthy()
  })

  it('ver Avance marca leídos los avisos de sus etapas, una sola vez', async () => {
    autenticarComo(DEVELOPER_USER)
    const listar = vi
      .spyOn(api, 'getDeveloperProgress')
      .mockResolvedValueOnce([fila({ noticeIds: ['n1', 'n2'] }), fila({ stageId: 's2' })])
      .mockResolvedValue([fila({})])
    const leer = vi.spyOn(api, 'markNotificationRead').mockResolvedValue(undefined as never)
    montarRuta(Route, '/developer/progress')

    await vi.waitFor(() => expect(listar).toHaveBeenCalledTimes(2))
    expect(leer.mock.calls).toEqual([['n1'], ['n2']])
  })

  it('mientras la reanudación está en vuelo, el botón queda deshabilitado', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue(TORRE_A)
    vi.spyOn(api, 'setMilestoneState').mockReturnValue(new Promise(() => {}))
    montarRuta(Route, '/developer/progress')

    const boton = (await screen.findByTestId('DEV-PROGRESS-RESUME-BTN')) as HTMLButtonElement
    await userEvent.click(boton)

    await vi.waitFor(() => expect(boton.disabled).toBe(true))
  })

  it('con dos etapas observadas, solo la que se está reanudando muestra el estado de carga', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue([
      fila({ stageId: 'o1', stageName: 'Uno', state: 'Observed' }),
      fila({ stageId: 'o2', stageName: 'Dos', sequenceOrder: 2, state: 'Observed' })
    ])
    vi.spyOn(api, 'setMilestoneState').mockReturnValue(new Promise(() => {}))
    montarRuta(Route, '/developer/progress')

    const botones = await screen.findAllByTestId('DEV-PROGRESS-RESUME-BTN')
    await userEvent.click(botones[0])

    await vi.waitFor(() => {
      expect((botones[0] as HTMLButtonElement).disabled).toBe(true)
      expect((botones[1] as HTMLButtonElement).disabled).toBe(true)
    })
    expect(botones[0].querySelector('[role="status"], svg.animate-spin')).toBeTruthy()
    expect(botones[1].querySelector('[role="status"], svg.animate-spin')).toBeNull()
  })

  it('la flecha de volver lleva al panel del developer', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue([])
    const router = montarRuta(Route, '/developer/progress', ['/developer'])

    await userEvent.click(await screen.findByRole('button', { name: t('nav.backToPanel') }))

    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/developer'))
  })

  it('cada etapa dice su peso, su plazo y los pasos que firma alguien más que el operador', async () => {
    autenticarComo(DEVELOPER_USER)
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue([
      fila({
        stageId: 'v2',
        stageName: 'Con reglas',
        weightBps: 2500,
        policy: {
          start: { keys: ['a'.repeat(56)], threshold: 1 },
          review: null,
          fallback: null,
          deadline: '2099-06-01T15:00:00.000Z'
        }
      }),
      fila({ stageId: 'v1', stageName: 'Sin reglas', sequenceOrder: 2 })
    ])
    montarRuta(Route, '/developer/progress')

    // El nombre sale también en el recorrido: la fila del detalle es la que cuenta "Etapa 1/2".
    const conReglas = (await screen.findByText(/Etapa 1\/2/)).closest('li')!
    expect(conReglas.textContent).toMatch(/Peso: 25\s?% · Plazo: .*2099/)
    expect(conReglas.textContent).toContain(`${t('stage.rules.start')}: Claves necesarias: 1 de 1`)
    expect(conReglas.textContent).not.toContain(t('stage.rules.review'))

    const sinReglas = screen.getByText(/Etapa 2\/2/).closest('li')!
    expect(sinReglas.textContent).toContain(t('stage.rules.noDeadline'))
    expect(sinReglas.textContent).not.toContain(t('stage.rules.start'))
  })

  it('un plazo a menos de 7 días o vencido lo dice, salvo que la etapa esté completada (SPEC-902 G1-3)', async () => {
    autenticarComo(DEVELOPER_USER)
    const DIA = 24 * 60 * 60 * 1000
    const conPlazo = (stageId: string, dias: number, sobre: Partial<ProgressRow> = {}) =>
      fila({
        stageId,
        policy: {
          start: null,
          review: null,
          fallback: null,
          deadline: new Date(Date.now() + dias * DIA).toISOString()
        },
        ...sobre
      })
    vi.spyOn(api, 'getDeveloperProgress').mockResolvedValue([
      conPlazo('lejos', 8),
      conPlazo('cerca', 6),
      conPlazo('vencida', -1),
      conPlazo('completada', -1, { state: 'Completed' })
    ])
    montarRuta(Route, '/developer/progress')

    const texto = async (n: number) =>
      (await screen.findByText(new RegExp(`Etapa ${n}/4`))).closest('li')?.textContent
    expect(await texto(1)).toContain('· Plazo: ')
    expect(await texto(2)).toContain('· El plazo vence pronto: ')
    expect(await texto(3)).toContain('· El plazo venció: ')
    expect(await texto(4)).toContain('· Plazo: ')
  })
})
