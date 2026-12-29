import type { SessionUser } from '../api/types'

export interface Session {
  token: string
  user: SessionUser
}

const KEY = 'proptrust.session'

export function getSession(): Session | null {
  try {
    const raw = window.localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

export function setSession(session: Session): void {
  window.localStorage.setItem(KEY, JSON.stringify(session))
}

export function clearSession(): void {
  window.localStorage.removeItem(KEY)
}

/** Ante un 401: borra la sesión solo si es la que se usó, y no una más nueva que abrió otra pestaña. */
export function descartarSesion(token: string | undefined): void {
  if (getSession()?.token === token) clearSession()
}

/** `storage` solo se dispara en las otras pestañas. `key` es null cuando se vació todo. */
export function alCambiarEnOtraPestana(avisar: () => void): void {
  window.addEventListener('storage', ({ key }) => {
    if (key === KEY || key === null) avisar()
  })
}
