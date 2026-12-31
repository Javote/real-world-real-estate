import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { cn } from './cn'

const styles = readFileSync(path.join(import.meta.dirname, '../styles.css'), 'utf8')
const tokens = (grupo: string) =>
  [...styles.matchAll(new RegExp(`^\\s*--${grupo}-([\\w-]+):`, 'gm'))].map((m) => m[1] as string)

describe('cn conoce los tokens de styles.css', () => {
  it.each(tokens('text'))(
    'text-%s es un tamaño: convive con el color y pisa a otro tamaño',
    (t) => {
      expect(cn(`text-${t}`, 'text-verified')).toBe(`text-${t} text-verified`)
      expect(cn('text-base', `text-${t}`)).toBe(`text-${t}`)
    }
  )

  it.each(tokens('spacing'))('p-%s y p-0 se pisan: gana el último', (t) => {
    expect(cn(`p-${t}`, 'p-0')).toBe('p-0')
    expect(cn('p-0', `p-${t}`)).toBe(`p-${t}`)
  })

  it.each(tokens('shadow'))('shadow-%s es una sombra y no su color', (t) => {
    expect(cn(`shadow-${t}`, 'shadow-none')).toBe('shadow-none')
  })
})
