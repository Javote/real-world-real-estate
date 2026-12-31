// Una wallet del navegador (CIP-30): la extensión se anota en `window.cardano`. Acá solo se usa lo que
// hace falta para firmar un mensaje; nada de esto mueve fondos.

type ApiDeWallet = {
  getChangeAddress: () => Promise<string>
  signData: (address: string, payloadHex: string) => Promise<{ signature: string; key: string }>
}
type Extension = { name?: string; enable?: () => Promise<ApiDeWallet> }

export type WalletDelNavegador = { id: string; nombre: string }

const extensiones = () =>
  ((window as { cardano?: Record<string, Extension | undefined> }).cardano ?? {}) as Record<
    string,
    Extension | undefined
  >

/** Las que están instaladas. Se lee cada vez: una extensión puede anotarse después de cargar la página. */
export const walletsInstaladas = (): WalletDelNavegador[] =>
  Object.entries(extensiones()).flatMap(([id, e]) =>
    typeof e?.enable === 'function' ? [{ id, nombre: e.name ?? id }] : []
  )

const enHex = (texto: string) =>
  Array.from(new TextEncoder().encode(texto), (b) => b.toString(16).padStart(2, '0')).join('')

/** La persona no aprobó, o la wallet falló: CIP-30 no da un error que se pueda traducir. */
export class LaWalletNoFirmo extends Error {}

/** Pide permiso, y la firma del mensaje con la dirección de la cuenta abierta en la wallet. */
export async function firmarMensaje(id: string, message: string) {
  try {
    const wallet = await extensiones()[id]!.enable!()
    const address = await wallet.getChangeAddress()
    const { signature, key } = await wallet.signData(address, enHex(message))
    return { message, address, signature, key }
  } catch (causa) {
    throw new LaWalletNoFirmo('la wallet no firmó', { cause: causa })
  }
}
