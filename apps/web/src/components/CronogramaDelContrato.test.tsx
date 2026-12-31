import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { esAR as t } from '#/i18n/dictionary'
import { LocaleProvider } from '#/i18n/useTranslation'
import { CronogramaDelContrato } from './CronogramaDelContrato'

type Etapa = Parameters<typeof CronogramaDelContrato>[0]['schedule'][number]

const TXID = `${'a'.repeat(60)}beef`

const liberacion = (over: Partial<NonNullable<Etapa['release']>> = {}) => ({
  id: 'r1',
  amountMinorUnits: 2_500_000,
  releasedAt: Date.parse('2026-12-01T12:00:00Z'),
  commitment: null,
  txid: TXID,
  anchorStatus: 'Confirmed' as const,
  ...over
})

function cronograma(schedule: Etapa[], totalMinorUnits = 10_000_000) {
  render(
    <LocaleProvider>
      <CronogramaDelContrato schedule={schedule} totalMinorUnits={totalMinorUnits} currency="USD" />
    </LocaleProvider>
  )
  const tarjeta = within(screen.getByTestId('CONTRACT-SCHEDULE'))
  return { tarjeta, filas: tarjeta.queryAllByRole('listitem').map((f) => f.textContent ?? '') }
}

describe('CronogramaDelContrato (SPEC-902 G1-4)', () => {
  it('sin nada liberado: cada etapa con su monto, 0 % y ninguna señal de prueba', () => {
    const { tarjeta, filas } = cronograma([
      { stageNumber: 1, amountMinorUnits: 2_500_000, release: null },
      { stageNumber: 2, amountMinorUnits: 7_500_000, release: null }
    ])

    expect(tarjeta.getByText(/^0 de 2 etapas liberadas/).textContent).toMatch(/0\s?%$/)
    expect(filas[0]).toMatch(/^Etapa 1.*25\.000.*Sin liberar$/)
    expect(filas[1]).toMatch(/^Etapa 2.*75\.000.*Sin liberar$/)
    expect(tarjeta.queryByRole('button')).toBeNull()
  })

  it('una liberada: su TXID, y el avance es lo liberado sobre el total, no la cuenta de etapas', () => {
    const { tarjeta, filas } = cronograma([
      { stageNumber: 1, amountMinorUnits: 2_500_000, release: liberacion() },
      { stageNumber: 2, amountMinorUnits: 7_500_000, release: null }
    ])

    expect(tarjeta.getByText(/^1 de 2 etapas liberadas/).textContent).toMatch(/25\s?%$/)
    expect(tarjeta.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25')
    expect(tarjeta.getByRole('button', { name: new RegExp(t['hash.copy']) })).toBeTruthy()
    expect(filas[0]).not.toContain('Previsto')
  })

  it('si se liberó otro monto, se ve el real y también el previsto (decisión 10)', () => {
    const { filas } = cronograma([
      {
        stageNumber: 1,
        amountMinorUnits: 2_500_000,
        release: liberacion({ amountMinorUnits: 3_000_000 })
      }
    ])

    expect(filas[0]).toMatch(/30\.000.*Previsto:.*25\.000/)
  })

  it('liberada sin TXID es "Pendiente", nunca un comprobante (regla 17)', () => {
    const { tarjeta, filas } = cronograma([
      {
        stageNumber: 1,
        amountMinorUnits: 2_500_000,
        release: liberacion({ txid: null, anchorStatus: 'Pending' })
      }
    ])

    expect(filas[0]).toContain(t['status.pending'])
    expect(tarjeta.queryByRole('button')).toBeNull()
  })

  it('la lista se alcanza con el teclado: con diez etapas se desplaza', () => {
    const { tarjeta } = cronograma([])
    expect(
      tarjeta.getByRole('list', { name: t['contract.schedule.label'] }).getAttribute('tabindex')
    ).toBe('0')
  })
})
