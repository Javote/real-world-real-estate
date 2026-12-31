import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { esAR } from '#/i18n/dictionary'
import { LocaleProvider } from '#/i18n/useTranslation'
import * as progreso from '#/lib/stageProgress'
import { fabrica } from '#/test/fabrica'
import { SeccionesDelNotario } from './SeccionesDelNotario'

const HASH_DEL_PDF = 'c'.repeat(64)
const CONTRATO = {
  id: 'c1',
  totalMinorUnits: 12_000_000,
  currency: 'USD',
  document: {
    sha256Hash: HASH_DEL_PDF,
    uploadedAt: '2026-12-30T12:00:00.000Z',
    confirmedAt: null,
    txid: null
  }
}
const artefacto = (kind: 'stage' | 'evidence' | 'release', label: string) => ({
  kind,
  referenceId: label,
  label,
  sha256: null,
  txid: null,
  uploadSignature: null
})
const DOSSIER = fabrica.dossier({
  artifacts: [
    artefacto('stage', 'Cimentación'),
    artefacto('evidence', 'plano.pdf'),
    artefacto('release', '#1')
  ]
})

const montar = (secciones = fabrica.secciones(), puedeRevisar = true, dossier = DOSSIER) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider>
        <SeccionesDelNotario dossier={dossier} secciones={secciones} puedeRevisar={puedeRevisar} />
      </LocaleProvider>
    </QueryClientProvider>
  )

const legal = () => within(screen.getByTestId('NOT-SECTION-LEGAL-002'))
const financiera = () => within(screen.getByTestId('NOT-SECTION-FINANCIAL-003'))
const identidad = () => within(screen.getByTestId('NOT-SECTION-IDENTITY-001'))
const BOTON = { name: esAR['notary.section.review'] }

describe('SeccionesDelNotario', () => {
  afterEach(() => vi.restoreAllMocks())

  it('reparte los artefactos: etapas y evidencia en la legal, liberaciones en la financiera', () => {
    montar()
    expect(legal().getByText('Cimentación')).toBeTruthy()
    expect(legal().getByText('plano.pdf')).toBeTruthy()
    expect(legal().queryByText('#1')).toBeNull()
    expect(financiera().getByText('#1')).toBeTruthy()
  })

  it('sin contrato ni liberaciones lo dice, y no inventa un monto', () => {
    montar(undefined, true, fabrica.dossier())
    expect(legal().getByText(esAR['notary.section.legal.noContract'])).toBeTruthy()
    expect(financiera().getByText(esAR['notary.section.financial.noReleases'])).toBeTruthy()
    expect(financiera().queryByText(esAR['notary.section.financial.total'])).toBeNull()
  })

  it('con contrato: el monto, el PDF "Pendiente" y la descarga por la ruta del notario', async () => {
    const pdf = new Blob(['x'])
    const bajar = vi.spyOn(api, 'downloadNotaryContractDocument').mockResolvedValue(pdf)
    const guardar = vi.spyOn(progreso, 'bajarBlob').mockImplementation(() => undefined)
    montar(fabrica.secciones({ contract: CONTRATO }))

    expect(financiera().getByText(/120\.000/)).toBeTruthy()
    expect(legal().getAllByText(esAR['developer.contracts.pendingBadge']).length).toBeGreaterThan(0)
    await userEvent.click(legal().getByRole('button', { name: esAR['contract.document.download'] }))
    expect(bajar).toHaveBeenCalledWith('c1')
    await vi.waitFor(() => expect(guardar).toHaveBeenCalled())
  })

  it('manda los hashes que muestra', async () => {
    const revisar = vi.spyOn(api, 'reviewDossierSection').mockResolvedValue(fabrica.secciones())
    montar(fabrica.secciones({ contract: CONTRATO }))
    await userEvent.click(legal().getByRole('button', BOTON))
    expect(revisar).toHaveBeenCalledWith('d1', {
      section: 'legal',
      masterHash: DOSSIER.masterHash,
      contractSha256: HASH_DEL_PDF
    })
  })

  it('sin PDF manda null, y mientras tanto no se puede pedir otra', async () => {
    const revisar = vi.spyOn(api, 'reviewDossierSection').mockReturnValue(new Promise(() => {}))
    montar()
    await userEvent.click(identidad().getByRole('button', BOTON))
    expect(revisar.mock.calls[0]?.[1].contractSha256).toBeNull()
    expect((legal().getByRole('button', BOTON) as HTMLButtonElement).disabled).toBe(true)
  })

  it('revisada: dice quién y cuándo, sin botón; si algo cambió, vuelve a pedirla', () => {
    const constancia = { reviewedAt: '2026-12-30T12:00:00.000Z', reviewedBy: 'Nora Paz' }
    montar(
      fabrica.secciones({
        sections: [
          { section: 'identity', ...constancia, outdated: false },
          { section: 'legal', ...constancia, outdated: true },
          { section: 'financial', ...constancia, reviewedBy: null, outdated: false }
        ]
      })
    )
    expect(identidad().getByText(/Nora Paz dejó constancia/)).toBeTruthy()
    expect(identidad().queryByRole('button', BOTON)).toBeNull()
    expect(legal().getByText(/algo cambió después/)).toBeTruthy()
    expect(legal().getByRole('button', BOTON)).toBeTruthy()
  })

  it('quien no puede revisar no ve el botón', () => {
    montar(undefined, false)
    expect(screen.queryByRole('button', BOTON)).toBeNull()
  })

  it('si el dossier cambió, lo dice en esa sección y en ninguna otra', async () => {
    vi.spyOn(api, 'reviewDossierSection').mockRejectedValue(
      new ApiError(409, 'changed', { code: 'DOSSIER_CHANGED' })
    )
    montar()
    await userEvent.click(financiera().getByRole('button', BOTON))
    expect((await financiera().findByRole('alert')).textContent).toBe(
      esAR['notary.dossier.error.DOSSIER_CHANGED']
    )
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })
})
