import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { type TranslationKey, esAR as t } from '#/i18n/dictionary'
import { LocaleProvider } from '#/i18n/useTranslation'
import { MiWallet } from './MiWallet'

const VINCULADA = {
  id: 'w1',
  address: 'addr_test1vabcdefghijk',
  createdAt: '2026-12-31T12:00:00.000Z'
}
const FIRMA = { signature: '84', key: 'a4' }

const instalar = (cardano: unknown) => Object.assign(window, { cardano })
const lace = (signData: () => Promise<unknown> = async () => FIRMA) => ({
  lace: { name: 'Lace', enable: async () => ({ getChangeAddress: async () => '60ab', signData }) }
})

function montar(respuesta: Awaited<ReturnType<typeof api.getWallet>>) {
  const leer = vi.spyOn(api, 'getWallet').mockResolvedValue(respuesta)
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider>
        <MiWallet />
      </LocaleProvider>
    </QueryClientProvider>
  )
  return { leer, container }
}

const tocar = async (nombre: string) =>
  userEvent.click(await screen.findByRole('button', { name: nombre }))
const vincularConLace = async () => {
  await tocar(t['profile.wallet.link'])
  await tocar('Vincular con Lace')
}

describe('MiWallet (SPEC-902 G2-1b)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    instalar(undefined)
  })

  it('apagada y sin wallet, no dibuja nada', async () => {
    const { leer, container } = montar({ enabled: false, wallet: null })
    await waitFor(() => expect(leer).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })

  it('apagada con una wallet vinculada, se la puede desvincular', async () => {
    montar({ enabled: false, wallet: VINCULADA })
    expect(await screen.findByRole('button', { name: t['profile.wallet.revoke'] })).toBeTruthy()
  })

  it('pide el mensaje, lo firma la wallet y lo manda; después relee', async () => {
    instalar(lace())
    vi.spyOn(api, 'requestWalletChallenge').mockResolvedValue({ message: 'mensaje' })
    const mandar = vi.spyOn(api, 'linkWallet').mockResolvedValue(VINCULADA)
    const { leer } = montar({ enabled: true, wallet: null })
    await screen.findByText(t['profile.wallet.helper'])
    leer.mockResolvedValue({ enabled: true, wallet: VINCULADA })
    await vincularConLace()

    expect(mandar).toHaveBeenCalledWith({ message: 'mensaje', address: '60ab', ...FIRMA })
    expect(await screen.findByText(/^Vinculada el/)).toBeTruthy()
  })

  it('sin extensión lo dice, y busca de nuevo sin recargar', async () => {
    montar({ enabled: true, wallet: null })
    await tocar(t['profile.wallet.link'])
    expect(screen.getByRole('status').textContent).toBe(t['profile.wallet.none'])
    instalar(lace())
    await tocar(t['profile.wallet.searchAgain'])
    expect(screen.getByRole('button', { name: 'Vincular con Lace' })).toBeTruthy()
  })

  it('mientras una firma, no se puede tocar la otra', async () => {
    instalar({ ...lace(() => new Promise(() => {})), eternl: { name: 'Eternl', enable: vi.fn() } })
    vi.spyOn(api, 'requestWalletChallenge').mockResolvedValue({ message: 'mensaje' })
    montar({ enabled: true, wallet: null })
    await vincularConLace()
    const [laQueFirma, laOtra] = ['Lace', 'Eternl'].map((n) =>
      screen.getByRole('button', { name: `Vincular con ${n}` })
    )
    expect([laQueFirma, laOtra].map((b) => (b as HTMLButtonElement).disabled)).toEqual([true, true])
    expect(laQueFirma?.querySelector('svg')).not.toBeNull()
    expect(laOtra?.querySelector('svg')).toBeNull()
  })

  it('si no aprueba en la wallet, lo dice y no manda nada', async () => {
    instalar(lace(() => Promise.reject(new Error('declined'))))
    vi.spyOn(api, 'requestWalletChallenge').mockResolvedValue({ message: 'mensaje' })
    const mandar = vi.spyOn(api, 'linkWallet')
    montar({ enabled: true, wallet: null })
    await vincularConLace()
    expect((await screen.findByRole('alert')).textContent).toBe(t['profile.wallet.error.notSigned'])
    expect(mandar).not.toHaveBeenCalled()
  })

  it.each([
    ['WALLET_LINK_FAILED', 400],
    ['WALLET_IN_USE', 409],
    ['WALLET_ALREADY_LINKED', 409]
  ])('%s se explica con sus palabras', async (code, status) => {
    instalar(lace())
    vi.spyOn(api, 'requestWalletChallenge').mockResolvedValue({ message: 'mensaje' })
    vi.spyOn(api, 'linkWallet').mockRejectedValue(new ApiError(status, 'no', { code }))
    montar({ enabled: true, wallet: null })
    await vincularConLace()
    expect((await screen.findByRole('alert')).textContent).toBe(
      t[`profile.wallet.error.${code}` as TranslationKey]
    )
  })

  it('desvincular pregunta antes, y cancelar no hace nada', async () => {
    const revocar = vi.spyOn(api, 'revokeWallet').mockResolvedValue(undefined)
    montar({ enabled: true, wallet: VINCULADA })
    await tocar(t['profile.wallet.revoke'])
    await screen.findByText(t['profile.wallet.revokeBody'])
    await tocar(t['common.cancel'])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(revocar).not.toHaveBeenCalled()

    await tocar(t['profile.wallet.revoke'])
    await screen.findByRole('dialog')
    await tocar(t['profile.wallet.revoke'])
    expect(revocar).toHaveBeenCalledWith('w1')
  })

  it('si desvincular falla, cierra la pregunta y lo dice', async () => {
    vi.spyOn(api, 'revokeWallet').mockRejectedValue(new ApiError(500, 'no', {}))
    montar({ enabled: true, wallet: VINCULADA })
    await tocar(t['profile.wallet.revoke'])
    await screen.findByRole('dialog')
    await tocar(t['profile.wallet.revoke'])
    expect((await screen.findByRole('alert')).textContent).toBe(t['error.generic'])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
