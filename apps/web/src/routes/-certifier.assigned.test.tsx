import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '#/api/port'
import { esAR as t } from '#/i18n/dictionary'
import { autenticarComo, CERTIFIER_USER, montarRuta } from './-test-mount'
import { Route } from './certifier.assigned'

const proyectos = [
  {
    id: 'p1',
    name: 'Torre B',
    stages: [
      { id: 's1', name: 'Terreno', sequenceOrder: 1, state: 'Completed' },
      { id: 's2', name: 'Fundaciones', sequenceOrder: 2, state: 'InProgress' }
    ]
  }
] as unknown as Awaited<ReturnType<typeof api.listProjects>>

function montar() {
  return montarRuta(Route.options.component as () => React.ReactElement, '/certifier/assigned', [
    '/certifier/stage/$stageId'
  ])
}

describe('/certifier/assigned', () => {
  beforeEach(() => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierAssignments').mockResolvedValue([])
    vi.spyOn(api, 'listProjects').mockResolvedValue([])
  })
  afterEach(() => vi.restoreAllMocks())

  it('la solapa 2 renderiza la cola de stages asignados dentro del panel', async () => {
    vi.spyOn(api, 'getCertifierAssignments').mockResolvedValue([
      { stageId: 's1', projectName: 'Torre A', stageName: 'Cimentación', sequenceOrder: 1 }
    ])

    montar()

    await screen.findByText('Torre A')
    expect(screen.queryByText(t['certifier.queue.allStages'])).toBeNull()
  })

  it('debajo están todas las etapas de sus proyectos, y a una ya certificada se llega con un enlace', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(proyectos)

    const router = montar()

    await screen.findByRole('heading', { name: t['certifier.queue.allStages'] })
    const torre = screen.getByText('Torre B').closest('article')!
    const [certificada, enCurso] = within(torre).getAllByRole('link')
    expect(certificada!.textContent).toContain(t['stage.state.Completed'])
    expect(enCurso!.textContent).toContain(t['stage.state.InProgress'])

    await userEvent.click(certificada!)
    await screen.findByText('/certifier/stage/$stageId')
    expect(router.state.location.pathname).toBe('/certifier/stage/s1')
  })
})
