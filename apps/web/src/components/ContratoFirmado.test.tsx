import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import type { DeveloperContract } from '#/api/types'
import { esAR as t } from '#/i18n/dictionary'
import { LocaleProvider } from '#/i18n/useTranslation'
import { bajarBlob } from '#/lib/stageProgress'
import { ContratoFirmado } from './ContratoFirmado'

vi.mock('#/lib/stageProgress', () => ({ bajarBlob: vi.fn() }))

const HASH = 'ab'.repeat(32)
const DOCUMENTO = {
  sha256Hash: HASH,
  uploadedAt: '2026-12-30T12:00:00.000Z',
  confirmedAt: null,
  txid: null
}

function montar(document: DeveloperContract['document'] = null) {
  const queryClient = new QueryClient()
  const invalidar = vi.spyOn(queryClient, 'invalidateQueries')
  render(
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <ContratoFirmado projectId="p1" contrato={{ id: 'c1', unitReference: '4B', document }} />
      </LocaleProvider>
    </QueryClientProvider>
  )
  return invalidar
}

const pdf = (nombre = 'contrato.pdf') =>
  new File([`%PDF-1.4 ${nombre}`], nombre, { type: 'application/pdf' })
const abrir = (accion: string) => {
  fireEvent.click(screen.getByRole('button', { name: accion }))
  return screen.getByLabelText<HTMLInputElement>(t['contract.document.dropzone'])
}
const enviar = (accion: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name: accion, hidden: false })
const elegir = async (...files: File[]) => {
  fireEvent.change(abrir(t['contract.document.upload']), { target: { files } })
  await screen.findByText(files[0]!.name)
}

describe('ContratoFirmado (SPEC-902 G3-3b)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('sin documento lo dice, y no ofrece descargar ni muestra una señal de prueba', () => {
    montar()
    expect(screen.getByText(t['contract.document.missing'])).toBeTruthy()
    expect(screen.queryByRole('button', { name: t['contract.document.download'] })).toBeNull()
    expect(screen.queryByText(t['developer.contracts.pendingBadge'])).toBeNull()
  })

  it('con documento muestra el hash y que está pendiente, nunca registrado en cadena', () => {
    montar(DOCUMENTO)
    expect(screen.getByText('ababab...abab')).toBeTruthy()
    expect(screen.getByText(t['developer.contracts.pendingBadge'])).toBeTruthy()
    expect(screen.queryByText(t['developer.contracts.anchoredBadge'])).toBeNull()
    expect(screen.getByRole('button', { name: t['contract.document.replace'] })).toBeTruthy()
  })

  it('confirmado por el comprador lo dice, y ya no ofrece reemplazarlo', () => {
    montar({ ...DOCUMENTO, confirmedAt: '2026-12-31T12:00:00.000Z' })
    expect(screen.getByText(/^El comprador lo confirmó el 31 dic/)).toBeTruthy()
    expect(screen.getByRole('button', { name: t['contract.document.download'] })).toBeTruthy()
    expect(screen.queryByRole('button', { name: t['contract.document.replace'] })).toBeNull()
  })

  it('anclado lo dice con su TXID; confirmado y sin TXID sigue pendiente', () => {
    const confirmado = { ...DOCUMENTO, confirmedAt: '2026-12-31T12:00:00.000Z' }
    montar(confirmado)
    expect(screen.getByText(t['developer.contracts.pendingBadge'])).toBeTruthy()
    cleanup()

    montar({ ...confirmado, txid: 'cd'.repeat(32) })
    expect(screen.getByText(t['developer.contracts.anchoredBadge'])).toBeTruthy()
    expect(screen.getByText('cdcdcd...cdcd')).toBeTruthy()
    expect(screen.queryByText(t['developer.contracts.pendingBadge'])).toBeNull()
  })

  it('sube el PDF elegido, refresca el proyecto y cierra', async () => {
    const subir = vi.spyOn(api, 'uploadContractDocument').mockResolvedValue(DOCUMENTO)
    const invalidar = montar()
    const archivo = pdf()
    await elegir(archivo)
    fireEvent.click(enviar(t['contract.document.upload']))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(subir).toHaveBeenCalledWith('c1', archivo)
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['proyecto', 'p1'] })
  })

  it('mientras sube lo dice y no deja mandarlo dos veces', async () => {
    vi.spyOn(api, 'uploadContractDocument').mockReturnValue(new Promise(() => {}))
    montar()
    await elegir(pdf())
    fireEvent.click(enviar(t['contract.document.upload']))
    const boton = await screen.findByRole<HTMLButtonElement>('button', {
      name: t['contract.document.sending']
    })
    expect(boton.disabled).toBe(true)
  })

  it('sin archivo no se envía nada', () => {
    const subir = vi.spyOn(api, 'uploadContractDocument')
    montar()
    abrir(t['contract.document.upload'])
    expect(enviar(t['contract.document.upload']).disabled).toBe(true)
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!)
    expect(subir).not.toHaveBeenCalled()
  })

  it('rechaza lo que no es un PDF y un segundo archivo', async () => {
    montar()
    const input = abrir(t['contract.document.upload'])
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'foto.png', { type: 'image/png' })] }
    })
    expect(await screen.findByText('foto.png no es un PDF válido.')).toBeTruthy()

    fireEvent.change(input, { target: { files: [pdf('a.pdf'), pdf('b.pdf')] } })
    expect(await screen.findByText('b.pdf no entra: el contrato es un solo archivo.')).toBeTruthy()
  })

  it.each([
    [409, 'CONTRACT_DOCUMENT_CONFIRMED', 'contract.document.error.CONTRACT_DOCUMENT_CONFIRMED'],
    [500, 'INTERNAL_SERVER_ERROR', 'contract.document.error']
  ] as const)('si falla con %i lo dice y deja reintentar', async (status, code, clave) => {
    vi.spyOn(api, 'uploadContractDocument').mockRejectedValue(new ApiError(status, code, { code }))
    montar()
    await elegir(pdf())
    fireEvent.click(enviar(t['contract.document.upload']))
    expect((await screen.findByRole('alert')).textContent).toBe(t[clave])

    fireEvent.click(screen.getByRole('button', { name: t['common.cancel'] }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('descarga el archivo con el nombre de la unidad, y si no puede lo dice', async () => {
    const blob = new Blob(['x'])
    const bajar = vi.spyOn(api, 'downloadContractDocument').mockResolvedValueOnce(blob)
    montar(DOCUMENTO)
    const boton = screen.getByRole('button', { name: t['contract.document.download'] })
    fireEvent.click(boton)
    await waitFor(() => expect(bajarBlob).toHaveBeenCalledWith(blob, 'contrato-4B.pdf'))
    expect(bajar).toHaveBeenCalledWith('c1')

    bajar.mockRejectedValueOnce(new ApiError(404, 'no'))
    fireEvent.click(boton)
    expect((await screen.findByRole('alert')).textContent).toBe(
      t['contract.document.downloadError']
    )
  })
})
