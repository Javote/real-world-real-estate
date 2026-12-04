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
      return new Response(JSON.stringify(cuerpo), {
        status,
        headers: { 'Content-Type': 'application/json' }
      })
    })
  )
}

// El link público sigue por el cliente del contrato (SPEC-609): la request es la que armaba
// `request()` a mano. Lo demás del dossier lo sirve el HttpApi y va por `request()` (E4).
describe('el dossier por el cliente del contrato: mismo verbo, path y cuerpo', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('getPublicDossier', async () => {
    responder({})
    await api.getPublicDossier('tok')
    expect(pedidos).toEqual([{ metodo: 'GET', ruta: '/api/v1/public/dossier/tok', cuerpo: '' }])
  })
})
