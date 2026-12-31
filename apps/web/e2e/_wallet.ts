import { createPrivateKey, createPublicKey, sign } from 'node:crypto'
import type { Page } from '@playwright/test'

// Una wallet CIP-30 de mentira con una clave de prueba fija: aprueba siempre y firma con Ed25519 de verdad,
// así la API verifica lo mismo que con una real. El hash de cada clave (blake2b-224) lo calculó Lucid una vez.
const HASHES = {
  1: '0d6a577e9441ad8ed9663931906e4d43ece8f82c712b1d0235affb06',
  2: '008b47844d92812fc30d1f0ac9b6fbf38778ccba9db8312ad9079079'
} as const

const cabecera = (tipo: number, n: number) =>
  n < 24
    ? Buffer.from([(tipo << 5) | n])
    : n < 256
      ? Buffer.from([(tipo << 5) | 24, n])
      : Buffer.from([(tipo << 5) | 25, n >> 8, n & 255])
const bytes = (b: Buffer) => Buffer.concat([cabecera(2, b.length), b])
const texto = (s: string) => Buffer.concat([cabecera(3, s.length), Buffer.from(s)])
const entero = (n: number) => (n < 0 ? cabecera(1, -1 - n) : cabecera(0, n))
const lista = (...items: Buffer[]) => Buffer.concat([cabecera(4, items.length), ...items])
const mapa = (...pares: [Buffer, Buffer][]) =>
  Buffer.concat([cabecera(5, pares.length), ...pares.flat()])
const FALSE = Buffer.from([0xf4])

function firmarDatos(n: keyof typeof HASHES, payloadHex: string) {
  const privada = createPrivateKey({
    key: Buffer.concat([
      Buffer.from('302e020100300506032b657004220420', 'hex'),
      Buffer.alloc(32, n)
    ]),
    format: 'der',
    type: 'pkcs8'
  })
  const publica = createPublicKey(privada).export({ format: 'der', type: 'spki' }).subarray(-32)
  const payload = bytes(Buffer.from(payloadHex, 'hex'))
  const protegido = bytes(
    mapa([entero(1), entero(-8)], [texto('address'), bytes(Buffer.from(`60${HASHES[n]}`, 'hex'))])
  )
  const firma = sign(
    null,
    lista(texto('Signature1'), protegido, bytes(Buffer.alloc(0)), payload),
    privada
  )
  return {
    signature: lista(protegido, mapa([texto('hashed'), FALSE]), payload, bytes(firma)).toString(
      'hex'
    ),
    key: mapa(
      [entero(1), entero(1)],
      [entero(3), entero(-8)],
      [entero(-1), entero(6)],
      [entero(-2), bytes(publica)]
    ).toString('hex')
  }
}

/** Instala la extensión en la página. Va antes de navegar. */
export async function conWallet(page: Page, n: keyof typeof HASHES) {
  await page.exposeFunction('__firmarDatos', (payload: string) => firmarDatos(n, payload))
  await page.addInitScript((address) => {
    const w = window as unknown as {
      __firmarDatos: (payload: string) => Promise<unknown>
      cardano: unknown
    }
    w.cardano = {
      prueba: {
        name: 'Wallet de prueba',
        enable: async () => ({
          getChangeAddress: async () => address,
          signData: (_: string, payload: string) => w.__firmarDatos(payload)
        })
      }
    }
  }, `60${HASHES[n]}`)
}
