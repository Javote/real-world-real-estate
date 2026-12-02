import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './port'

interface Pedido {
  metodo: string
  ruta: string
  cuerpo: string
}

let pedidos: Pedido[] = []

function responder(cuerpo: unknown, status = 200) {
  pedidos = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (entrada: Request) => {
      const url = new URL(entrada.url)
      pedidos.push({
        metodo: entrada.method,
        ruta: url.pathname + url.search,
        cuerpo: await entrada.text()
      })
      return new Response(status === 204 ? null : JSON.stringify(cuerpo), {
        status,
        headers: { 'Content-Type': 'application/json' }
      })
    })
  )
}

// Las notificaciones van por el cliente del contrato (SPEC-616): las mismas requests que armaba
// `request()` a mano.
describe('las notificaciones por el cliente del contrato: mismo verbo, path y cuerpo', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each<[string, () => Promise<unknown>, Pedido]>([
    [
      'listNotifications sin filtro',
      () => api.listNotifications(),
      { metodo: 'GET', ruta: '/api/v1/investor/notifications', cuerpo: '' }
    ],
    [
      'listNotifications por unidad y categoría',
      () => api.listNotifications({ unitId: 'u1', category: 'stage' }),
      {
        metodo: 'GET',
        ruta: '/api/v1/investor/notifications?unitId=u1&category=stage',
        cuerpo: ''
      }
    ],
    [
      'getUnreadCount',
      () => api.getUnreadCount(),
      { metodo: 'GET', ruta: '/api/v1/notifications/unread-count', cuerpo: '' }
    ]
  ])('%s', async (_nombre, llamar, esperado) => {
    responder([])
    await llamar()
    expect(pedidos).toEqual([esperado])
  })

  it('markNotificationRead es un PATCH sin cuerpo, y un 204 se resuelve sin valor', async () => {
    responder(null, 204)

    await expect(api.markNotificationRead('n1')).resolves.toBeUndefined()
    expect(pedidos).toEqual([
      { metodo: 'PATCH', ruta: '/api/v1/notifications/n1/read', cuerpo: '' }
    ])
  })
})
