import { createHash } from 'node:crypto'
import { mensajeDelLote } from '@plataforma/shared/firma-de-evidencia'
import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '#/api/port'
import { challengeDelLote, firmarLote, registrarPasskey } from './firmaDeEvidencia'

vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(async () => ({ id: 'cred', response: {} })),
  startRegistration: vi.fn(async () => ({ id: 'nueva', response: {} }))
}))

type Passkeys = Awaited<ReturnType<typeof api.listPasskeys>>
const passkey = (credentialId: string, transports: string[] = []) =>
  ({
    id: `id-${credentialId}`,
    credentialId,
    transports,
    createdAt: '',
    lastUsedAt: null
  }) as Passkeys[number]

const archivo = (texto: string) => new File([texto], 'a.pdf', { type: 'application/pdf' })

// Lo que arma la API (`platform/webauthn.ts`), con el crypto de Node: tienen que coincidir.
const comoLaApi = (stageId: string, textos: string[]) =>
  createHash('sha256')
    .update(
      mensajeDelLote(
        stageId,
        textos.map((t) => createHash('sha256').update(t).digest('hex'))
      )
    )
    .digest('base64url')

describe('la firma del lote en la web (D-112)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('el challenge es el mismo que arma la API', async () => {
    const textos = ['%PDF uno', '%PDF dos']
    expect(await challengeDelLote('s1', textos.map(archivo))).toBe(comoLaApi('s1', textos))
  })

  it('con passkeys, firma ofreciendo esas y pidiendo verificar a la persona', async () => {
    vi.spyOn(api, 'listPasskeys').mockResolvedValue([passkey('c1', ['internal']), passkey('c2')])
    const registrar = vi.spyOn(api, 'passkeyRegistrationOptions')

    const firma = await firmarLote('s1', [archivo('%PDF')])

    expect(JSON.parse(firma)).toEqual({ id: 'cred', response: {} })
    expect(registrar).not.toHaveBeenCalled()
    expect(vi.mocked(startAuthentication)).toHaveBeenLastCalledWith({
      optionsJSON: {
        challenge: comoLaApi('s1', ['%PDF']),
        userVerification: 'required',
        allowCredentials: [
          { id: 'c1', type: 'public-key', transports: ['internal'] },
          { id: 'c2', type: 'public-key', transports: [] }
        ]
      }
    })
  })

  it('sin passkeys, registra una primero y firma con ella', async () => {
    vi.spyOn(api, 'listPasskeys')
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([passkey('nueva')])
    vi.spyOn(api, 'passkeyRegistrationOptions').mockResolvedValue({ challenge: 'x' } as never)
    const alta = vi.spyOn(api, 'registerPasskey').mockResolvedValue(passkey('nueva'))

    await firmarLote('s1', [archivo('%PDF')])

    expect(vi.mocked(startRegistration)).toHaveBeenLastCalledWith({
      optionsJSON: { challenge: 'x' }
    })
    expect(alta).toHaveBeenCalledWith({ id: 'nueva', response: {} })
    expect(vi.mocked(startAuthentication).mock.lastCall?.[0].optionsJSON.allowCredentials).toEqual([
      { id: 'nueva', type: 'public-key', transports: [] }
    ])
  })

  it('registrarPasskey pide las opciones, crea la passkey y la manda', async () => {
    vi.spyOn(api, 'passkeyRegistrationOptions').mockResolvedValue({ challenge: 'y' } as never)
    const alta = vi.spyOn(api, 'registerPasskey').mockResolvedValue(passkey('nueva'))
    await registrarPasskey()
    expect(alta).toHaveBeenCalledTimes(1)
  })
})
