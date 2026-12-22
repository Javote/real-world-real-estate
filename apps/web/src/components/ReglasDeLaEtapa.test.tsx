import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { esAR as t } from '#/i18n/dictionary'
import { formatDateTime } from '#/i18n/format'
import { LocaleProvider } from '#/i18n/useTranslation'
import type { PoliticaDeLaEtapa } from '#/lib/reglasDeLaEtapa'
import { ReglasDeLaEtapa } from './ReglasDeLaEtapa'

const PLAZO = '2027-06-01T15:00:00.000Z'
const A = 'a'.repeat(56)
const B = 'b'.repeat(56)

function reglas(policy: PoliticaDeLaEtapa, weightBps = 1000) {
  render(
    <LocaleProvider>
      <ReglasDeLaEtapa weightBps={weightBps} policy={policy} />
    </LocaleProvider>
  )
  const tarjeta = within(screen.getByTestId('STAGE-RULES'))
  return {
    tarjeta,
    valorDe: (nombre: string) => tarjeta.getByText(nombre).nextElementSibling as HTMLElement
  }
}

describe('ReglasDeLaEtapa (SPEC-902 G1-1)', () => {
  it('un hilo v1: el peso, sin plazo, y todo lo firma el operador', () => {
    const { tarjeta, valorDe } = reglas(null, 1250)

    expect(valorDe(t['stage.rules.weight']).textContent).toMatch(/^12,5\s?%$/)
    expect(valorDe(t['stage.rules.deadline']).textContent).toBe(t['stage.rules.noDeadline'])
    expect(valorDe(t['stage.rules.start']).textContent).toBe(t['stage.rules.operator'])
    expect(valorDe(t['stage.rules.review']).textContent).toBe(t['stage.rules.operator'])
    expect(valorDe(t['stage.rules.contract']).textContent).toBe('v1')
    expect(tarjeta.queryByText(t['stage.rules.fallback'])).toBeNull()
    expect(tarjeta.queryByText(t['stage.rules.operatorAlways'])).toBeNull()
  })

  it('un hilo v2 con firmantes y plazo: cuántas claves hacen falta, cuáles, y el respaldo', () => {
    const { tarjeta, valorDe } = reglas({
      start: { keys: [A], threshold: 1 },
      review: { keys: [A, B], threshold: 2 },
      fallback: null,
      deadline: PLAZO
    })

    expect(valorDe(t['stage.rules.deadline']).textContent).toBe(formatDateTime(PLAZO, 'es-AR'))
    expect(valorDe(t['stage.rules.start']).textContent).toContain('Claves necesarias: 1 de 1')
    const juzgan = valorDe(t['stage.rules.review'])
    expect(juzgan.textContent).toContain('Claves necesarias: 2 de 2')
    expect(within(juzgan).getByText('aaaaaa...aaaa')).toBeDefined()
    expect(within(juzgan).getByText('bbbbbb...bbbb')).toBeDefined()
    expect(valorDe(t['stage.rules.fallback']).textContent).toBe(t['stage.rules.operator'])
    expect(valorDe(t['stage.rules.contract']).textContent).toBe('v2')
    expect(tarjeta.getByText(t['stage.rules.operatorAlways'])).toBeDefined()
  })

  it('sin plazo, el respaldo configurado no se muestra: nunca llega a firmar', () => {
    const { tarjeta } = reglas({
      start: null,
      review: null,
      fallback: { keys: [A], threshold: 1 },
      deadline: null
    })

    expect(tarjeta.queryByText(t['stage.rules.fallback'])).toBeNull()
    expect(tarjeta.queryByText(t['stage.rules.operatorAlways'])).toBeNull()
  })
})
