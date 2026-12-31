import { afterEach, describe, expect, it, vi } from 'vitest'
import { firmarMensaje, LaWalletNoFirmo, walletsInstaladas } from './walletDelNavegador'

const instalar = (cardano: unknown) => Object.assign(window, { cardano })

describe('walletDelNavegador (CIP-30)', () => {
  afterEach(() => instalar(undefined))

  it('lista solo lo que se puede habilitar, con su nombre o su id', () => {
    expect(walletsInstaladas()).toEqual([])
    const enable = vi.fn()
    instalar({ lace: { name: 'Lace', enable }, eternl: { enable }, _nota: 'x', vacia: undefined })
    expect(walletsInstaladas()).toEqual([
      { id: 'lace', nombre: 'Lace' },
      { id: 'eternl', nombre: 'eternl' }
    ])
  })

  it('firma el mensaje en hex con la dirección de la cuenta abierta', async () => {
    const signData = vi.fn().mockResolvedValue({ signature: '84', key: 'a4', deMas: 1 })
    instalar({ lace: { enable: async () => ({ getChangeAddress: async () => '60ab', signData }) } })
    expect(await firmarMensaje('lace', 'Hola 1')).toEqual({
      message: 'Hola 1',
      address: '60ab',
      signature: '84',
      key: 'a4'
    })
    expect(signData).toHaveBeenCalledWith('60ab', '486f6c612031')
  })

  it('si la persona no aprueba, lo dice con su propio error', async () => {
    instalar({ lace: { enable: () => Promise.reject({ code: -3, info: 'refused' }) } })
    await expect(firmarMensaje('lace', 'x')).rejects.toBeInstanceOf(LaWalletNoFirmo)
  })
})
