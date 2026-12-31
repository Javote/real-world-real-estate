import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useClaveDeIdempotencia } from './idempotencia'

describe('useClaveDeIdempotencia (SPEC-701 R3)', () => {
  it('el mismo body, la misma clave: un reintento no crea otra vez', () => {
    const { result } = renderHook(() => useClaveDeIdempotencia())

    const primera = result.current.claveDe({ unitReference: '5A' })
    expect(result.current.claveDe({ unitReference: '5A' })).toBe(primera)
  })

  it('otro body es otro intento, con otra clave', () => {
    const { result } = renderHook(() => useClaveDeIdempotencia())

    const primera = result.current.claveDe({ unitReference: '5A' })
    expect(result.current.claveDe({ unitReference: '5B' })).not.toBe(primera)
  })

  it('después de renovar, el mismo body es un alta nueva', () => {
    const { result } = renderHook(() => useClaveDeIdempotencia())

    const primera = result.current.claveDe({ unitReference: '5A' })
    result.current.renovar()
    expect(result.current.claveDe({ unitReference: '5A' })).not.toBe(primera)
  })

  it('la clave sobrevive a un re-render', () => {
    const { result, rerender } = renderHook(() => useClaveDeIdempotencia())

    const primera = result.current.claveDe({ unitReference: '5A' })
    rerender()
    expect(result.current.claveDe({ unitReference: '5A' })).toBe(primera)
  })
})
