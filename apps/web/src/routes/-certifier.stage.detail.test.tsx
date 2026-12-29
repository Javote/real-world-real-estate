import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '#/api/port'
import { ApiError } from '#/api/transporte'
import { esAR as t } from '#/i18n/dictionary'
import { descargarEvidencia } from '#/lib/aperturas'
import { autenticarComo, CERTIFIER_USER, montarRuta } from './-test-mount'
import { Route } from './certifier.stage.$stageId'

function unStage(overrides: Partial<Awaited<ReturnType<typeof api.getCertifierStage>>> = {}) {
  return {
    id: 's1',
    name: 'Cimentación',
    sequenceOrder: 1,
    state: 'InProgress' as const,
    validationCritical: true,
    weightBps: 1000,
    policy: null,
    projectId: 'p1',
    projectName: 'Torre A',
    evidence: [
      {
        id: 'e1',
        originalFilename: 'plano.pdf',
        category: 'plan',
        authoritative: true,
        mimeType: 'application/pdf',
        sha256Hash: 'a'.repeat(64),
        uploadedAt: new Date('2026-09-01T00:00:00Z'),
        txid: null
      }
    ],
    bundle: null,
    history: [],
    ...overrides
  }
}

function montarStage() {
  return montarRuta(
    Route.options.component as () => React.ReactElement,
    '/certifier/stage/$stageId',
    ['/certifier'],
    '/certifier/stage/s1'
  )
}

describe('/certifier/stage/$stageId', () => {
  beforeEach(() => {
    vi.spyOn(api, 'listOpenDisputes').mockResolvedValue([])
  })
  afterEach(() => vi.restoreAllMocks())

  it('CER-STAGE-VIEW-001: con evidencia, muestra el documento y habilita Certify', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())

    montarStage()

    await screen.findByText('plano.pdf')
    const certificar = screen.getByTestId('CER-CERTIFY-001') as HTMLButtonElement
    expect(certificar.disabled).toBe(false)
  })

  it('mientras carga la etapa: indicador de carga, ni "sin evidencia" ni acciones', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockReturnValue(new Promise(() => {}))

    montarStage()

    await screen.findByRole('status')
    expect(screen.queryByText('Todavía no hay evidencia anclada para esta etapa.')).toBeNull()
    expect(screen.queryByTestId('CER-CERTIFY-001')).toBeNull()
    expect(screen.queryByRole('button', { name: /observar/i })).toBeNull()
  })

  it('sin evidencia: Certify queda deshabilitado y se ve el empty-state, no el botón escondido', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage({ evidence: [] }))

    montarStage()

    await screen.findByText('Todavía no hay evidencia anclada para esta etapa.')
    expect((screen.getByTestId('CER-CERTIFY-001') as HTMLButtonElement).disabled).toBe(true)
  })

  it('etapa ya certificada (Completed): la barra de acciones desaparece', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage({ state: 'Completed' }))

    montarStage()

    await screen.findByText('plano.pdf')
    expect(screen.queryByTestId('CER-CERTIFY-001')).toBeNull()
  })

  it('CER-CERTIFY-001: certificar llama a api.certifyStage y navega de vuelta al panel', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
    const certificar = vi
      .spyOn(api, 'certifyStage')
      .mockResolvedValue({ anchor: { txid: 'b'.repeat(64), status: 'Confirmed' } })

    montarStage()

    await screen.findByText('plano.pdf')
    await userEvent.click(screen.getByTestId('CER-CERTIFY-001'))

    expect(certificar).toHaveBeenCalledWith('s1')
    await screen.findByText('/certifier')
  })

  it('un error al certificar muestra el mensaje de error de la pantalla', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
    vi.spyOn(api, 'certifyStage').mockRejectedValue(new Error('falló'))

    montarStage()

    await screen.findByText('plano.pdf')
    await userEvent.click(screen.getByTestId('CER-CERTIFY-001'))

    await screen.findByText('No se pudo certificar. Revisá el estado de la etapa.')
  })

  it('con el hilo atrasado, le dice que reintente en un minuto', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
    vi.spyOn(api, 'certifyStage').mockRejectedValue(
      new ApiError(409, 'behind', { code: 'STAGE_THREAD_BEHIND' })
    )

    montarStage()

    await screen.findByText('plano.pdf')
    await userEvent.click(screen.getByTestId('CER-CERTIFY-001'))

    await screen.findByText(/Probá de nuevo en un minuto/)
  })

  it('antes del plazo de la etapa, le dice que faltan las firmas que fijó', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
    vi.spyOn(api, 'certifyStage').mockRejectedValue(
      new ApiError(409, 'plazo', { code: 'STAGE_POLICY_DEADLINE_NOT_REACHED' })
    )

    montarStage()

    await screen.findByText('plano.pdf')
    await userEvent.click(screen.getByTestId('CER-CERTIFY-001'))

    await screen.findByText(/alcanza la firma de respaldo/)
  })

  it('CER-OBSERVE-001: observar abre el modal y manda la nota a api.observeStage', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
    const observar = vi
      .spyOn(api, 'observeStage')
      .mockResolvedValue({ anchor: { txid: null, status: 'Pending' } })

    montarStage()

    await screen.findByText('plano.pdf')
    await userEvent.click(screen.getByRole('button', { name: 'Observar' }))

    const nota = await screen.findByLabelText(/observaciones/i)
    await userEvent.type(nota, 'Falta la certificación de obra', { delay: null })
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }))

    expect(observar).toHaveBeenCalledWith('s1', 'Falta la certificación de obra')
    await screen.findByText('/certifier')
  })
  it('cancelar el modal de observación lo cierra sin observar', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
    const observar = vi.spyOn(api, 'observeStage')

    montarStage()

    await screen.findByText('plano.pdf')
    await userEvent.click(screen.getByRole('button', { name: 'Observar' }))
    await screen.findByLabelText(/observaciones/i)
    await userEvent.click(screen.getByRole('button', { name: /cancelar/i }))

    await vi.waitFor(() => expect(screen.queryByLabelText(/observaciones/i)).toBeNull())
    expect(observar).not.toHaveBeenCalled()
  })

  it('mientras certifica, el botón dice "Certificando…"', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
    vi.spyOn(api, 'certifyStage').mockReturnValue(new Promise(() => {}))

    montarStage()

    await screen.findByText('plano.pdf')
    await userEvent.click(screen.getByTestId('CER-CERTIFY-001'))

    await screen.findByText('Certificando…')
  })

  describe('lo que se revisa, y lo que queda registrado como abierto', () => {
    const TXID = 'f'.repeat(64)
    const conPaquete = () =>
      unStage({
        state: 'Completed',
        evidence: [{ ...unStage().evidence[0]!, txid: TXID }],
        bundle: { id: 'b1', txid: TXID },
        history: [
          {
            id: 'h1',
            toState: 'Observed',
            createdAt: new Date('2026-09-02T00:00:00Z'),
            note: 'Falta el acta de replanteo',
            txid: TXID
          },
          {
            id: 'h2',
            toState: 'Completed',
            createdAt: new Date('2026-09-03T00:00:00Z'),
            note: null,
            txid: null
          }
        ]
      })
    const conVisorDePdf = (puede: boolean) =>
      Object.defineProperty(navigator, 'pdfViewerEnabled', { value: puede, configurable: true })
    const abrirDocumento = async () =>
      userEvent.click(await screen.findByRole('button', { name: 'plano.pdf' }))

    beforeEach(() => {
      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:falso'), revokeObjectURL: vi.fn() })
      conVisorDePdf(true)
    })

    it('abrir la etapa se registra una vez, recién cuando cargó', async () => {
      autenticarComo(CERTIFIER_USER)
      let llegar: (s: ReturnType<typeof unStage>) => void = () => {}
      vi.spyOn(api, 'getCertifierStage').mockReturnValue(
        new Promise((resolve) => {
          llegar = resolve
        })
      )
      montarStage()

      await screen.findByRole('status')
      expect(api.recordStageOpen).not.toHaveBeenCalled()

      llegar(unStage())
      await screen.findByText('plano.pdf')
      expect(api.recordStageOpen).toHaveBeenCalledExactlyOnceWith('s1')
      expect(api.recordEvidenceOpen).not.toHaveBeenCalled()
    })

    it('si la etapa no se puede leer, no se registra nada', async () => {
      autenticarComo(CERTIFIER_USER)
      const pedir = vi
        .spyOn(api, 'getCertifierStage')
        .mockRejectedValue(new ApiError(403, 'Forbidden'))
      montarStage()

      await waitFor(() => expect(pedir).toHaveBeenCalled())
      expect(api.recordStageOpen).not.toHaveBeenCalled()
    })

    it('muestra la historia: estado, nota y TXID, o Pendiente si todavía no tiene', async () => {
      autenticarComo(CERTIFIER_USER)
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue(conPaquete())
      montarStage()

      const historia = (await screen.findByText(t['certifier.stage.history'])).closest('article')!
      const [observada, completada] = within(historia).getAllByRole('listitem')
      expect(observada!.textContent).toContain(t['stage.state.Observed'])
      expect(observada!.textContent).toContain('Falta el acta de replanteo')
      expect(observada!.textContent).not.toContain(t['status.pending'])
      expect(completada!.textContent).toContain(t['stage.state.Completed'])
      expect(completada!.textContent).toContain(t['status.pending'])
    })

    it('sin movimientos, lo dice', async () => {
      autenticarComo(CERTIFIER_USER)
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
      montarStage()

      await screen.findByText(t['certifier.stage.noHistory'])
    })

    it('un PDF se ve en el visor y recién ahí queda registrado; volver a abrirlo es otra apertura', async () => {
      autenticarComo(CERTIFIER_USER)
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue(conPaquete())
      let llegar: (b: Blob) => void = () => {}
      vi.spyOn(api, 'downloadEvidence').mockReturnValueOnce(
        new Promise((resolve) => {
          llegar = resolve
        })
      )
      montarStage()
      await abrirDocumento()

      const visor = await screen.findByRole('dialog')
      expect(within(visor).getByRole('status').textContent).toBe(t['common.loading'])
      expect(api.recordEvidenceOpen).not.toHaveBeenCalled()

      llegar(new Blob(['%PDF']))
      const pagina = await within(visor).findByTitle('plano.pdf')
      expect(pagina.tagName).toBe('IFRAME')
      expect(api.recordEvidenceOpen).toHaveBeenCalledExactlyOnceWith('e1', 'document')

      vi.spyOn(api, 'downloadEvidence').mockResolvedValue(new Blob(['%PDF']))
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await abrirDocumento()
      await waitFor(() => expect(api.recordEvidenceOpen).toHaveBeenCalledTimes(2))
    })

    it('una foto se ve como imagen', async () => {
      autenticarComo(CERTIFIER_USER)
      const etapa = conPaquete()
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue({
        ...etapa,
        evidence: [{ ...etapa.evidence[0]!, mimeType: 'image/png' }]
      })
      vi.spyOn(api, 'downloadEvidence').mockResolvedValue(new Blob(['x']))
      montarStage()
      await abrirDocumento()

      expect(
        (await screen.findByAltText(t['document.category.document'])).getAttribute('src')
      ).toBe('blob:falso')
      expect(api.recordEvidenceOpen).toHaveBeenCalledExactlyOnceWith('e1', 'document')
    })

    it('un navegador que no dibuja PDF lo dice y no registra nada hasta que se descarga', async () => {
      conVisorDePdf(false)
      autenticarComo(CERTIFIER_USER)
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue(conPaquete())
      const bajar = vi.spyOn(api, 'downloadEvidence').mockResolvedValue(new Blob(['%PDF']))
      montarStage()
      await abrirDocumento()

      await screen.findByText(t['document.noInline'])
      expect(bajar).not.toHaveBeenCalled()
      expect(api.recordEvidenceOpen).not.toHaveBeenCalled()

      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
      const visor = screen.getByRole('dialog')
      await userEvent.click(within(visor).getByRole('button', { name: t['document.download'] }))
      await waitFor(() =>
        expect(api.recordEvidenceOpen).toHaveBeenCalledExactlyOnceWith('e1', 'download')
      )
    })

    it('si el archivo no llega, avisa y no registra', async () => {
      autenticarComo(CERTIFIER_USER)
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue(conPaquete())
      vi.spyOn(api, 'downloadEvidence').mockRejectedValue(new ApiError(404, 'no'))
      montarStage()
      await abrirDocumento()

      await screen.findByText(t['document.loadError'])
      expect(api.recordEvidenceOpen).not.toHaveBeenCalled()
    })

    it('descargar desde la lista baja el archivo y queda registrado como descarga, no como visto', async () => {
      autenticarComo(CERTIFIER_USER)
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue(conPaquete())
      const bajar = vi.spyOn(api, 'downloadEvidence').mockResolvedValue(new Blob(['%PDF']))
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
      montarStage()

      await userEvent.click(await screen.findByRole('button', { name: t['document.download'] }))
      await waitFor(() => expect(click).toHaveBeenCalled())
      expect(bajar).toHaveBeenCalledWith('e1')
      await waitFor(() =>
        expect(api.recordEvidenceOpen).toHaveBeenCalledExactlyOnceWith('e1', 'download')
      )
    })

    it('si el archivo no se pudo bajar, la descarga no se registra', async () => {
      autenticarComo(CERTIFIER_USER)
      const bajar = vi.spyOn(api, 'downloadEvidence').mockRejectedValue(new ApiError(404, 'no'))

      await expect(
        descargarEvidencia({ id: 'e1', originalFilename: 'plano.pdf' })
      ).rejects.toMatchObject({ status: 404 })
      expect(bajar).toHaveBeenCalledWith('e1')
      expect(api.recordEvidenceOpen).not.toHaveBeenCalled()
    })

    it('la prueba: ver los archivos no la registra; abrir la de un archivo, sí', async () => {
      autenticarComo(CERTIFIER_USER)
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue(conPaquete())
      vi.spyOn(api, 'getBundleFiles').mockResolvedValue({
        bundleId: 'b1',
        merkleRoot: 'a'.repeat(64),
        files: [{ evidenceId: 'e1', sha256Hash: 'a'.repeat(64), filename: 'plano.pdf' }]
      })
      vi.spyOn(api, 'getMerkleProof').mockResolvedValue({
        merkleRoot: 'a'.repeat(64),
        leaf: 'a'.repeat(64),
        proof: [],
        signerUserId: 'u1',
        signature: null,
        anchorStatus: 'Confirmed',
        txid: TXID,
        timestamp: null
      })
      montarStage()
      await userEvent.click(
        await screen.findByRole('button', { name: t['investor.stage.openMilestone'] })
      )

      const dialogo = await screen.findByRole('dialog')
      const archivo = (await within(dialogo).findByText('plano.pdf')).closest('li')!
      expect(api.recordEvidenceOpen).not.toHaveBeenCalled()

      await userEvent.click(within(archivo).getByRole('button', { name: t['merkle.openProof'] }))
      await within(dialogo).findByText(t['merkle.singleFile'])
      expect(api.recordEvidenceOpen).toHaveBeenCalledExactlyOnceWith('e1', 'proof')

      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    })

    it('desde la lista de evidencia, "Ver prueba" abre la de ese documento', async () => {
      autenticarComo(CERTIFIER_USER)
      vi.spyOn(api, 'getCertifierStage').mockResolvedValue(conPaquete())
      vi.spyOn(api, 'getBundleFiles').mockResolvedValue({
        bundleId: 'b1',
        merkleRoot: 'a'.repeat(64),
        files: [{ evidenceId: 'e1', sha256Hash: 'a'.repeat(64), filename: 'plano.pdf' }]
      })
      vi.spyOn(api, 'getMerkleProof').mockResolvedValue({
        merkleRoot: 'a'.repeat(64),
        leaf: 'a'.repeat(64),
        proof: [],
        signerUserId: 'u1',
        signature: null,
        anchorStatus: 'Confirmed',
        txid: TXID,
        timestamp: null
      })
      montarStage()

      await userEvent.click(await screen.findByRole('button', { name: t['merkle.openProof'] }))

      const dialogo = await screen.findByRole('dialog')
      await within(dialogo).findByText(t['merkle.singleFile'])
      expect(api.recordEvidenceOpen).toHaveBeenCalledExactlyOnceWith('e1', 'proof')
    })
  })

  it('muestra las reglas de la etapa: su peso y quién la firma', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage({ weightBps: 2500 }))

    montarStage()

    const reglas = await screen.findByTestId('STAGE-RULES')
    expect(reglas.textContent).toMatch(/25\s?%/)
    expect(reglas.textContent).toContain(t['stage.rules.operator'])
  })

  it('volver lleva a todas las etapas', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(unStage())
    const router = montarRuta(
      Route.options.component as () => React.ReactElement,
      '/certifier/stage/$stageId',
      ['/certifier/assigned'],
      '/certifier/stage/s1'
    )

    await userEvent.click(await screen.findByRole('button', { name: t['certifier.stage.back'] }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/certifier/assigned'))
  })

  it('mientras baja el paquete no dice "Sin raíz"; si no baja, dice que no se pudo abrir', async () => {
    autenticarComo(CERTIFIER_USER)
    vi.spyOn(api, 'getCertifierStage').mockResolvedValue(
      unStage({ bundle: { id: 'b1', txid: 'd'.repeat(64) } })
    )
    let fallar: (error: Error) => void = () => {}
    vi.spyOn(api, 'getBundleFiles').mockReturnValue(
      new Promise((_, reject) => {
        fallar = reject
      })
    )
    montarStage()

    await userEvent.click(
      await screen.findByRole('button', { name: t['investor.stage.openMilestone'] })
    )
    const dialogo = await screen.findByRole('dialog')
    await within(dialogo).findByRole('status')
    expect(within(dialogo).queryByText(t['merkle.pendingRoot'])).toBeNull()

    fallar(new ApiError(404, 'no'))
    await within(dialogo).findByText(t['merkle.proofError'])
    expect(within(dialogo).queryByText(t['merkle.pendingRoot'])).toBeNull()
  })
})
