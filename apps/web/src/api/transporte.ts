import { descartarSesion, getSession } from '../auth/session'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown
  ) {
    super(message)
  }
}

export const API_BASE = import.meta.env.VITE_API_ORIGIN ?? ''

/**
 * El `fetch` con sesión del front: pone el Bearer, borra la sesión ante un 401 y convierte toda
 * respuesta que no es 2xx en `ApiError`. Lo usa `request()`.
 */
export async function fetchConSesion(url: string, init: RequestInit = {}): Promise<Response> {
  const session = getSession()
  const headers = new Headers(init.headers)
  if (session) headers.set('Authorization', `Bearer ${session.token}`)

  const res = await fetch(url, { ...init, headers })

  if (res.status === 401) descartarSesion(session?.token)
  if (!res.ok) {
    let message = res.statusText
    let cuerpo: unknown
    try {
      const body = await res.json()
      cuerpo = body
      message = body?.message ?? JSON.stringify(body)
    } catch {}
    throw new ApiError(res.status, message, cuerpo)
  }
  return res
}
