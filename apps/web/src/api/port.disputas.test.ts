import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './port'

// Las disputas van por el cliente del contrato (SPEC-616).
describe('las disputas por el cliente del contrato', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('listOpenDisputes pide solo las abiertas de un proyecto', async () => {
    const pedidos: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (entrada: Request) => {
        const url = new URL(entrada.url)
        pedidos.push(`${entrada.method} ${url.pathname}${url.search}`)
        return new Response('[]', { headers: { 'Content-Type': 'application/json' } })
      })
    )

    await expect(api.listOpenDisputes('p1')).resolves.toEqual([])
    expect(pedidos).toEqual(['GET /api/v1/disputes?projectId=p1&status=Open'])
  })
})
