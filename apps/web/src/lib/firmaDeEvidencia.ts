import { mensajeDelLote } from '@plataforma/shared/firma-de-evidencia'
import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { api } from '#/api/port'

const aHex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')

const aBase64Url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

/** El challenge del lote, igual que lo arma la API: SHA-256 del mensaje, en base64url (D-112). */
export async function challengeDelLote(stageId: string, archivos: readonly File[]) {
  const hashes = await Promise.all(
    archivos.map(async (a) => aHex(await crypto.subtle.digest('SHA-256', await a.arrayBuffer())))
  )
  const mensaje = new TextEncoder().encode(mensajeDelLote(stageId, hashes))
  return aBase64Url(await crypto.subtle.digest('SHA-256', mensaje))
}

/** Registra una passkey en este dispositivo: la primera, o una nueva tras perder la anterior. */
export async function registrarPasskey() {
  const opciones = await api.passkeyRegistrationOptions()
  await api.registerPasskey(await startRegistration({ optionsJSON: opciones }))
}

/**
 * La firma del lote: la aserción WebAuthn como JSON, para el campo `signature` del multipart. Quien
 * no tiene passkey registra una primero; el sistema operativo pide la verificación (huella, cara o
 * PIN) y la clave privada nunca sale del dispositivo.
 */
export async function firmarLote(stageId: string, archivos: readonly File[]) {
  let passkeys = await api.listPasskeys()
  if (passkeys.length === 0) {
    await registrarPasskey()
    passkeys = await api.listPasskeys()
  }
  const respuesta = await startAuthentication({
    optionsJSON: {
      challenge: await challengeDelLote(stageId, archivos),
      userVerification: 'required',
      allowCredentials: passkeys.map((p) => ({
        id: p.credentialId,
        type: 'public-key' as const,
        transports: p.transports as AuthenticatorTransport[]
      }))
    }
  })
  return JSON.stringify(respuesta)
}
