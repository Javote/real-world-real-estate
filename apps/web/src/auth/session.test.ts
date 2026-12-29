import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  alCambiarEnOtraPestana,
  clearSession,
  descartarSesion,
  getSession,
  setSession
} from './session'

const USER = { id: 'u', email: 'a@b.c', role: 'developer', fullName: 'Dev' } as const

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('sesión', () => {
  it('guarda, lee y borra', () => {
    setSession({ token: 't', user: USER })
    expect(getSession()?.token).toBe('t')
    clearSession()
    expect(getSession()).toBeNull()
  })

  it('un valor guardado que no es JSON se lee como sin sesión', () => {
    window.localStorage.setItem('proptrust.session', '{roto')
    expect(getSession()).toBeNull()
  })

  it('vale para todas las pestañas: vive en localStorage', () => {
    setSession({ token: 't', user: USER })
    expect(window.localStorage.getItem('proptrust.session')).toContain('"t"')
    expect(window.sessionStorage.length).toBe(0)
  })

  it('un 401 de la sesión anterior no borra la que abrió otra pestaña', () => {
    setSession({ token: 'nueva', user: USER })
    descartarSesion('vieja')
    expect(getSession()?.token).toBe('nueva')
    descartarSesion('nueva')
    expect(getSession()).toBeNull()
  })

  it('avisa cuando otra pestaña entra, sale o vacía el storage, y no por otra clave', () => {
    const avisar = vi.fn()
    alCambiarEnOtraPestana(avisar)
    const cambia = (key: string | null) =>
      window.dispatchEvent(new StorageEvent('storage', { key }))

    cambia('propnexus.lang')
    expect(avisar).not.toHaveBeenCalled()
    cambia('proptrust.session')
    cambia(null)
    expect(avisar).toHaveBeenCalledTimes(2)
  })

  it('un storage que tira se lee como sin sesión', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(getSession()).toBeNull()
  })
})
