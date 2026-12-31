import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { esAR } from '#/i18n/dictionary'
import { fabrica } from '#/test/fabrica'
import { autenticarComo, montarRuta, NOTARY_USER } from './-test-mount'
import { Route } from './notary.dossier.$dossierId'

const ARTEFACTO = {
  kind: 'stage' as const,
  referenceId: 's1',
  label: 'Cimentación',
  sha256: 'd'.repeat(64),
  txid: null,
  uploadSignature: null
}
const unDossier = () => fabrica.dossier({ artifacts: [ARTEFACTO] })

const montar = () =>
  montarRuta(Route, '/notary/dossier/$dossierId', ['/notary'], '/notary/dossier/d1')

describe('/notary/dossier/$dossierId', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getDossierSections').mockResolvedValue(fabrica.secciones())
  })
  afterEach(() => vi.restoreAllMocks())

  it('el notario ve las tres secciones y puede dejar constancia', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue(unDossier())
    montar()

    for (const id of [
      'NOT-SECTION-IDENTITY-001',
      'NOT-SECTION-LEGAL-002',
      'NOT-SECTION-FINANCIAL-003'
    ]) {
      const seccion = await screen.findByTestId(id)
      expect(
        within(seccion).getByRole('button', { name: esAR['notary.section.review'] })
      ).toBeTruthy()
    }
  })

  it('el admin ve las secciones sin poder dejar constancia', async () => {
    vi.spyOn(api, 'getDossier').mockResolvedValue(unDossier())
    autenticarComo({ ...NOTARY_USER, role: 'admin' })
    montar()
    await screen.findByTestId('NOT-SECTION-LEGAL-002')
    expect(screen.queryByRole('button', { name: esAR['notary.section.review'] })).toBeNull()
  })

  it('NOT-DOSSIER-VIEW-001: pendiente de firma — muestra las acciones de firmar y rechazar', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue(unDossier())

    montar()

    await screen.findByText('Torre A · 4B')
    expect(screen.getByTestId('NOT-DOSSIER-SIGN-001')).toBeTruthy()
    expect(screen.getByTestId('NOT-DOSSIER-REJECT-001')).toBeTruthy()
  })

  it('firmado: las acciones desaparecen (firmar es terminal, D-026)', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue({
      ...unDossier(),
      status: 'signed',
      signatureTxid: 'b'.repeat(64),
      signedAt: '2026-09-02T00:00:00.000Z'
    })

    montar()

    await screen.findByText('Torre A · 4B')
    expect(screen.queryByTestId('NOT-DOSSIER-SIGN-001')).toBeNull()
    expect(screen.queryByTestId('NOT-DOSSIER-REJECT-001')).toBeNull()
  })

  it('rechazado: sin acciones hasta que el dossier cambie y vuelva a la cola', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue({
      ...unDossier(),
      status: 'rejected',
      rejectionNote: 'falta el permiso municipal'
    })

    montar()

    await screen.findByText('Torre A · 4B')
    expect(screen.queryByTestId('NOT-DOSSIER-SIGN-001')).toBeNull()
    expect(screen.queryByTestId('NOT-DOSSIER-REJECT-001')).toBeNull()
  })

  it('NOT-DOSSIER-SIGN-001: firmar llama a api.signDossier y navega de vuelta al panel', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue(unDossier())
    const firmar = vi.spyOn(api, 'signDossier').mockResolvedValue(undefined as never)

    montar()

    await screen.findByText('Torre A · 4B')
    await userEvent.click(screen.getByTestId('NOT-DOSSIER-SIGN-001'))

    expect(firmar).toHaveBeenCalledWith('d1', unDossier().masterHash)
    await screen.findByText('/notary')
  })

  it('NOT-DOSSIER-REJECT-001: abre el modal de observación y manda la nota a api.rejectDossier', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue(unDossier())
    const rechazar = vi.spyOn(api, 'rejectDossier').mockResolvedValue(undefined as never)

    montar()

    await screen.findByText('Torre A · 4B')
    await userEvent.click(screen.getByTestId('NOT-DOSSIER-REJECT-001'))

    const nota = await screen.findByLabelText(/observaciones/i)
    await userEvent.type(nota, 'Falta el plano firmado', { delay: null })
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))

    expect(rechazar).toHaveBeenCalledWith('d1', 'Falta el plano firmado', unDossier().masterHash)
    await screen.findByText('/notary')
  })

  it('si el dossier cambió desde que lo abrió, lo relee y le avisa, sin navegar', async () => {
    autenticarComo(NOTARY_USER)
    const leer = vi
      .spyOn(api, 'getDossier')
      .mockResolvedValueOnce(unDossier())
      .mockResolvedValue({ ...unDossier(), masterHash: 'b'.repeat(64) })
    vi.spyOn(api, 'signDossier').mockRejectedValue(
      new ApiError(409, 'changed', { code: 'DOSSIER_CHANGED' })
    )

    montar()

    await screen.findByText('Torre A · 4B')
    await userEvent.click(screen.getByTestId('NOT-DOSSIER-SIGN-001'))

    expect((await screen.findByRole('alert')).textContent).toBe(
      esAR['notary.dossier.error.DOSSIER_CHANGED']
    )
    await vi.waitFor(() => expect(leer).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('/notary')).toBeNull()
  })

  it('si el rechazo no entra, cierra el modal y muestra el error', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue(unDossier())
    vi.spyOn(api, 'rejectDossier').mockRejectedValue(new Error('falló'))

    montar()

    await screen.findByText('Torre A · 4B')
    await userEvent.click(screen.getByTestId('NOT-DOSSIER-REJECT-001'))
    await userEvent.type(await screen.findByLabelText(/observaciones/i), 'Falta', { delay: null })
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))

    expect((await screen.findByRole('alert')).textContent).toBe(esAR['error.generic'])
    await vi.waitFor(() => expect(screen.queryByLabelText(/observaciones/i)).toBeNull())
  })

  it('sin artifacts: muestra el estado vacío en vez de una lista vacía', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue({ ...unDossier(), artifacts: [] })

    montar()

    await screen.findByText('Torre A · 4B')
    expect(screen.queryByText('Cimentación')).toBeNull()
  })
  it('cancelar el modal de rechazo lo cierra sin rechazar', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue(unDossier())
    const rechazar = vi.spyOn(api, 'rejectDossier')

    montar()

    await screen.findByText('Torre A · 4B')
    await userEvent.click(screen.getByTestId('NOT-DOSSIER-REJECT-001'))
    await screen.findByLabelText(/observaciones/i)
    await userEvent.click(screen.getByRole('button', { name: /cancelar/i }))

    await vi.waitFor(() => expect(screen.queryByLabelText(/observaciones/i)).toBeNull())
    expect(rechazar).not.toHaveBeenCalled()
  })

  it('mientras firma, el botón dice "Firmando…"', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue(unDossier())
    vi.spyOn(api, 'signDossier').mockReturnValue(new Promise(() => {}))

    montar()

    await screen.findByText('Torre A · 4B')
    await userEvent.click(screen.getByTestId('NOT-DOSSIER-SIGN-001'))

    await screen.findByText('Firmando…')
  })

  it('un artifact sin sha256 se lista sin HashChip', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockResolvedValue({
      ...unDossier(),
      artifacts: [{ ...ARTEFACTO, sha256: null }]
    })

    montar()

    await screen.findByText('Cimentación')
    expect(screen.queryByText(/dddd/)).toBeNull()
  })
  it('mientras carga, el título y la carga dentro de la sección; nada del dossier', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockReturnValue(new Promise(() => {}))
    montar()

    const seccion = await screen.findByTestId('NOT-DOSSIER-VIEW-001')
    expect(within(seccion).getByRole('status')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Revisión de dossier' })).toBeTruthy()
    expect(screen.queryByTestId('NOT-DOSSIER-SIGN-001')).toBeNull()
  })

  it('un dossier que no existe (404) dice que no se encontró, sin acciones', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockRejectedValue(new ApiError(404, 'no'))
    montar()

    expect((await screen.findByRole('alert')).textContent).toBe(esAR['error.notFound'])
    expect(screen.queryByTestId('NOT-DOSSIER-SIGN-001')).toBeNull()
  })

  it('si la API falla, el error y no un dossier vacío', async () => {
    autenticarComo(NOTARY_USER)
    vi.spyOn(api, 'getDossier').mockRejectedValue(new ApiError(403, 'no'))
    montar()

    expect((await screen.findByRole('alert')).textContent).toBe(esAR['error.forbidden'])
  })
})
