import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { esAR as t } from '#/i18n/dictionary'
import { LocaleProvider } from '#/i18n/useTranslation'
import { ConfirmarContrato } from './ConfirmarContrato'

vi.mock('#/lib/stageProgress', () => ({ bajarBlob: vi.fn() }))

const [A, B] = ['ab'.repeat(32), 'cd'.repeat(32)]
const doc = (sha256Hash = A, confirmedAt: string | null = null) => ({
  sha256Hash,
  uploadedAt: '2026-12-30T12:00:00.000Z',
  confirmedAt,
  txid: null
})

function montar(documento = doc()) {
  const queryClient = new QueryClient()
  const invalidar = vi.spyOn(queryClient, 'invalidateQueries')
  const arbol = (d: typeof documento) => (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <ConfirmarContrato contrato={{ id: 'c1', unitReference: '4B' }} documento={d} />
      </LocaleProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(arbol(documento))
  return { invalidar, llega: (d: typeof documento) => rerender(arbol(d)) }
}

const boton = (clave: keyof typeof t) =>
  screen.queryByRole<HTMLButtonElement>('button', { name: t[clave] })
const tocar = (clave: keyof typeof t) => fireEvent.click(boton(clave)!)
const habilitado = () =>
  waitFor(() => expect(boton('investor.contract.document.confirm')?.disabled).toBe(false))

async function abrirYPreguntar() {
  tocar('contract.document.download')
  await habilitado()
  tocar('investor.contract.document.confirm')
}

describe('ConfirmarContrato (SPEC-902 G3-3c)', () => {
  beforeEach(() => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:pdf'), revokeObjectURL: vi.fn() })
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true })
    vi.spyOn(api, 'downloadContractDocument').mockResolvedValue(new Blob(['x']))
  })
  afterEach(() => vi.restoreAllMocks())

  it('no se puede confirmar sin haberlo abierto', () => {
    montar()
    expect(boton('investor.contract.document.confirm')?.disabled).toBe(true)
    expect(screen.getByText(t['investor.contract.document.openFirst'])).toBeTruthy()
  })

  it('lo muestra en pantalla, y recién ahí deja confirmarlo', async () => {
    montar()
    tocar('investor.contract.document.view')
    expect((await screen.findByTitle('contrato-4B.pdf')).getAttribute('src')).toBe('blob:pdf')

    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await habilitado()
  })

  it('si el PDF no llega lo dice, y sigue sin dejar confirmar', async () => {
    vi.spyOn(api, 'downloadContractDocument').mockRejectedValue(new ApiError(500, 'no'))
    montar()
    tocar('investor.contract.document.view')
    expect((await screen.findByRole('alert')).textContent).toBe(t['document.loadError'])
    expect(boton('investor.contract.document.confirm')?.disabled).toBe(true)
  })

  it('donde el navegador no dibuja un PDF, alcanza con descargarlo', async () => {
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: false, configurable: true })
    montar()
    expect(boton('investor.contract.document.view')).toBeNull()
    tocar('contract.document.download')
    await habilitado()
  })

  it('confirma el hash de lo que vio y refresca el contrato', async () => {
    const confirmar = vi.spyOn(api, 'confirmContractDocument').mockResolvedValue(doc(A, 'x'))
    const { invalidar } = montar()
    await abrirYPreguntar()
    expect(screen.getByText(t['investor.contract.document.confirmBody'])).toBeTruthy()
    expect(confirmar).not.toHaveBeenCalled()

    tocar('investor.contract.document.confirmSubmit')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(confirmar).toHaveBeenCalledWith('c1', A)
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['contrato'] })
  })

  it('cancelar no confirma nada', async () => {
    const confirmar = vi.spyOn(api, 'confirmContractDocument')
    montar()
    await abrirYPreguntar()
    tocar('common.cancel')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(confirmar).not.toHaveBeenCalled()
  })

  it('si llega otro archivo, hay que abrir el nuevo antes de confirmar', async () => {
    const { llega } = montar()
    await abrirYPreguntar()
    llega(doc(B))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(boton('investor.contract.document.confirm')?.disabled).toBe(true)
  })

  it.each([
    [
      409,
      'CONTRACT_DOCUMENT_CHANGED',
      'investor.contract.document.error.CONTRACT_DOCUMENT_CHANGED'
    ],
    [500, 'INTERNAL_SERVER_ERROR', 'investor.contract.document.error']
  ] as const)(
    'si falla con %i lo dice, y se va al volver a abrirlo',
    async (status, code, clave) => {
      vi.spyOn(api, 'confirmContractDocument').mockRejectedValue(
        new ApiError(status, code, { code })
      )
      montar()
      await abrirYPreguntar()
      tocar('investor.contract.document.confirmSubmit')
      expect((await screen.findByRole('alert')).textContent).toBe(t[clave])

      tocar('contract.document.download')
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    }
  )

  it('confirmado lo dice con su fecha, deja verlo y no vuelve a preguntar', () => {
    montar(doc(A, '2026-12-31T12:00:00.000Z'))
    expect(screen.getByText(/^Lo confirmaste el 31 dic/)).toBeTruthy()
    expect(boton('investor.contract.document.view')).toBeTruthy()
    expect(boton('investor.contract.document.confirm')).toBeNull()
    expect(screen.queryByText(t['investor.contract.document.openFirst'])).toBeNull()
  })
})
