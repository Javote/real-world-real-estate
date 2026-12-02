import { useRef } from 'react'

/**
 * La clave de idempotencia de un alta (SPEC-701 R3): reintentar el mismo body manda la misma clave, y
 * la API devuelve lo que ya creó en vez de crear otra vez. Un body distinto es otro intento y lleva
 * clave nueva; `renovar` la descarta después de un alta que salió bien, para que la próxima con los
 * mismos datos sea un alta nueva y no la repetición de la anterior.
 */
export function useClaveDeIdempotencia() {
  const ultima = useRef<{ cuerpo: string; clave: string } | null>(null)

  return {
    claveDe(cuerpo: unknown): string {
      const json = JSON.stringify(cuerpo)
      if (ultima.current?.cuerpo !== json) {
        ultima.current = { cuerpo: json, clave: crypto.randomUUID() }
      }
      return ultima.current.clave
    },
    renovar() {
      ultima.current = null
    }
  }
}
