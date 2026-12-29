import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './port'

// Las disputas van por el cliente del contrato (SPEC-616).
describe('las disputas por el cliente del contrato', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each<[string, () => Promise<unknown>, string]>([
    [
      'listOpenDisputes pide solo las abiertas de un proyecto',
      () => api.listOpenDisputes('p1'),
      'GET /api/v1/disputes?projectId=p1&status=Open '
    ],
    [
      'openDispute manda la etapa y el motivo',
      () => api.openDispute({ stageId: 's1', reason: 'No corresponde' }),
      'POST /api/v1/disputes {"stageId":"s1","reason":"No corresponde"}'
    ]
  ])('%s', async (_nombre, llamar, esperado) => {
    const pedidos: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (entrada: Request) => {
        const url = new URL(entrada.url)
        pedidos.push(`${entrada.method} ${url.pathname}${url.search} ${await entrada.text()}`)
        return new Response('[]', { headers: { 'Content-Type': 'application/json' } })
      })
    )

    await llamar()
    expect(pedidos).toEqual([esperado])
  })
})
