import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '#/api/port'
import { esAR } from '#/i18n/dictionary'
import { autenticarComo, INVESTOR_USER, montarRuta } from './-test-mount'
import { Route } from './project.$projectId.index'

vi.mock('leaflet', () => import('#/test/leaflet-falso'))

const t = esAR

type Proyecto = Awaited<ReturnType<typeof api.getProject>>
type Documento = Awaited<ReturnType<typeof api.listProjectDocuments>>[number]
type Favoritos = Awaited<ReturnType<typeof api.listFavorites>>

const stage = (n: number, state: string) => ({
  id: `s${n}`,
  projectId: 'p1',
  name: `Etapa-${n}`,
  sequenceOrder: n,
  state,
  validationCritical: true,
  weightBps: 1000,
  certifiedAt: null,
  certifiedById: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
})

const proyectoCompleto = (over: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
    name: 'Torre Norte',
    slug: 'torre-norte',
    address: 'Calle 1',
    city: 'Rosario',
    country: 'Argentina',
    latitude: -32.9,
    longitude: -60.6,
    totalUnits: 10,
    estimatedDelivery: '2027-06-15T12:00:00.000Z',
    status: 'in_progress',
    organizationId: 'org-1',
    coverUpdatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    stages: [stage(1, 'Completed'), stage(2, 'InProgress'), stage(3, 'Pending')],
    members: [],
    ...over
  }) as unknown as Proyecto

const proyectoMinimo = () =>
  proyectoCompleto({
    address: null,
    city: null,
    country: null,
    latitude: null,
    longitude: null,
    estimatedDelivery: null,
    organizationId: null,
    stages: []
  })

const documento = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    stageId: 's1',
    evidenceType: 'document',
    category: 'permit',
    authoritative: false,
    originalFilename: `${id}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 10,
    sha256Hash: 'a'.repeat(64),
    uploadedAt: '2026-05-10T12:00:00.000Z',
    txid: null,
    anchorStatus: 'Pending',
    ...over
  }) as unknown as Documento

const fotoDoc = (id: string) =>
  documento(id, {
    evidenceType: 'photo',
    mimeType: 'image/jpeg',
    originalFilename: `${id}.jpg`,
    txid: 'tx-foto'
  })

const RUTAS = [
  '/investor/buy',
  '/project/$projectId/progress',
  '/project/$projectId/developer',
  '/project/$projectId/stage/$stageId'
]

function montarConDatos(
  opciones: { proyecto?: Proyecto; documentos?: Documento[]; favoritos?: Favoritos } = {}
) {
  autenticarComo(INVESTOR_USER)
  vi.spyOn(api, 'getProject').mockResolvedValue(opciones.proyecto ?? proyectoCompleto())
  vi.spyOn(api, 'listProjectDocuments').mockResolvedValue(opciones.documentos ?? [])
  vi.spyOn(api, 'listFavorites').mockResolvedValue(opciones.favoritos ?? [])
  vi.spyOn(api, 'downloadEvidence').mockResolvedValue(new Blob(['x']))
  return montarRuta(Route, '/project/$projectId', RUTAS, '/project/p1')
}

describe('/project/:projectId (investor)', () => {
  beforeEach(() => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:falso'), revokeObjectURL: vi.fn() })
  })
  afterEach(() => vi.restoreAllMocks())

  it('INV-PROJECT-DETAIL-001: un 403 muestra "sin acceso" en vez del detalle', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'getProject').mockRejectedValue(new ApiError(403, 'no'))
    vi.spyOn(api, 'listFavorites').mockResolvedValue([])
    montarRuta(Route, '/project/$projectId', RUTAS, '/project/p1')

    const p = await screen.findByText(t['error.forbidden'], { selector: 'p' })
    expect(p.getAttribute('data-testid')).toBe('INV-PROJECT-DETAIL-001')
  })

  it.each([
    [404, t['error.notFound']],
    [500, t['error.generic']]
  ])(
    'INV-PROJECT-DETAIL-001: un %i dice el error en vez de cargar para siempre',
    async (status, texto) => {
      autenticarComo(INVESTOR_USER)
      vi.spyOn(api, 'getProject').mockRejectedValue(new ApiError(status, 'no'))
      vi.spyOn(api, 'listFavorites').mockResolvedValue([])
      montarRuta(Route, '/project/$projectId', RUTAS, '/project/p1')

      const detalle = await screen.findByTestId('INV-PROJECT-DETAIL-001')
      expect((await within(detalle).findByRole('alert')).textContent).toBe(texto)
      expect(within(detalle).queryByRole('status')).toBeNull()
    }
  )

  it('INV-PROJECT-DOCS-002: si los documentos no llegan dice el error, no que no hay', async () => {
    montarConDatos()
    vi.spyOn(api, 'listProjectDocuments').mockRejectedValue(new ApiError(500, 'no'))

    const docs = await screen.findByTestId('INV-PROJECT-DOCS-002')
    expect((await within(docs).findByRole('alert')).textContent).toBe(t['error.generic'])
    expect(docs.textContent).not.toContain(t['investor.project.docsEmpty'])
  })

  it('mientras carga: título genérico e indicador de carga, sin estado, favorito ni link al desarrollador', async () => {
    autenticarComo(INVESTOR_USER)
    vi.spyOn(api, 'getProject').mockReturnValue(new Promise(() => {}))
    vi.spyOn(api, 'listFavorites').mockReturnValue(new Promise(() => {}))
    montarRuta(Route, '/project/$projectId', RUTAS, '/project/p1')

    await screen.findByRole('heading', { name: t['panel.investor.title'] })
    const detalle = screen.getByTestId('INV-PROJECT-DETAIL-001')
    expect(within(detalle).getByRole('status')).toBeTruthy()
    expect(detalle.textContent).not.toContain(t['project.status.in_progress'])
    expect(screen.queryByRole('button', { name: t['investor.favorites.save'] })).toBeNull()
    expect(screen.queryByTestId('INV-DEVELOPER-LINK-004')).toBeNull()
  })

  it('proyecto completo: nombre, ubicación, estado, entrega y avance de la etapa actual', async () => {
    montarConDatos()

    await screen.findByRole('heading', { name: 'Torre Norte' })
    const detalle = screen.getByTestId('INV-PROJECT-DETAIL-001')
    expect(detalle.textContent).toContain(t['project.status.in_progress'])
    expect(detalle.textContent).toContain('Rosario, Argentina')
    expect(detalle.textContent).toContain('2027')
    expect(detalle.textContent).toContain('Etapa actual: Etapa-2')
    expect(detalle.textContent).toContain('33%')

    const tarjeta = screen.getByText(t['project.status.in_progress']).closest('article')
    expect(tarjeta?.className).toContain('bg-pending-light')
    expect(tarjeta?.className).toContain('text-pending')
    expect(tarjeta?.className).toContain('ring-inset')
    expect(tarjeta?.className).toContain('ring-pending')
    expect(tarjeta?.className).toContain('items-center')
    expect(tarjeta?.className).toContain('justify-center')
  })

  it('con todas las etapas completadas no hay "etapa actual" ni porcentaje', async () => {
    montarConDatos({
      proyecto: proyectoCompleto({ stages: [stage(1, 'Completed'), stage(2, 'Completed')] })
    })

    await screen.findByRole('heading', { name: 'Torre Norte' })
    expect(screen.getByTestId('INV-PROJECT-DETAIL-001').textContent).not.toContain('Etapa actual')
  })

  it('proyecto mínimo: sin ubicación ni entrega ni enlace al desarrollador; la tarjeta dice "Ubicación"', async () => {
    montarConDatos({ proyecto: proyectoMinimo() })

    await screen.findByRole('heading', { name: 'Torre Norte' })
    const detalle = screen.getByTestId('INV-PROJECT-DETAIL-001')
    expect(detalle.textContent).toContain(t['investor.project.location'])
    expect(screen.queryByRole('button', { name: t['investor.project.location'] })).toBeNull()
    expect(screen.queryByTestId('INV-DEVELOPER-LINK-004')).toBeNull()
    expect(detalle.textContent).not.toContain('Finalización')
  })

  it('sin coordenadas pero con ciudad: la tarjeta muestra el domicilio y no hay botón de mapa', async () => {
    montarConDatos({ proyecto: proyectoCompleto({ latitude: null, longitude: null }) })

    await screen.findByRole('heading', { name: 'Torre Norte' })
    expect(screen.getAllByText('Rosario, Argentina').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: t['investor.project.location'] })).toBeNull()
  })

  it('coordenadas sin ciudad ni país: el botón del mapa no lleva domicilio', async () => {
    montarConDatos({ proyecto: proyectoCompleto({ city: null, country: null }) })

    const boton = await screen.findByRole('button', { name: t['investor.project.location'] })
    expect(boton.textContent).toBe('')
  })

  it('el botón del mapa abre el modal de ubicación y se cierra con Escape', async () => {
    montarConDatos()

    await userEvent.click(
      await screen.findByRole('button', { name: t['investor.project.location'] })
    )

    await screen.findByRole('dialog', { name: t['investor.project.location'] })
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('INV-DEVELOPER-LINK-004: con organización, el enlace lleva al perfil del desarrollador', async () => {
    montarConDatos()

    await userEvent.click(await screen.findByTestId('INV-DEVELOPER-LINK-004'))

    await screen.findByText('/project/$projectId/developer')
  })

  it('un proyecto que no es favorito ofrece guardarlo', async () => {
    montarConDatos()
    const agregar = vi.spyOn(api, 'addFavorite').mockResolvedValue(undefined as never)

    const guardar = await screen.findByRole('button', { name: t['investor.favorites.save'] })
    expect(guardar.getAttribute('aria-pressed')).toBe('false')
    await userEvent.click(guardar)
    await waitFor(() => expect(agregar).toHaveBeenCalledWith('p1'))
  })

  it('un proyecto que ya es favorito ofrece sacarlo', async () => {
    montarConDatos({ favoritos: [{ id: 'p1' }] as unknown as Favoritos })
    const sacar = vi.spyOn(api, 'removeFavorite').mockResolvedValue(undefined as never)

    const boton = await screen.findByRole('button', { name: t['investor.favorites.unsave'] })
    expect(boton.getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(boton)
    await waitFor(() => expect(sacar).toHaveBeenCalledWith('p1'))
  })

  it('INV-PROJECT-DOCS-002: sin documentos, el aviso vacío', async () => {
    montarConDatos()

    const docs = await screen.findByTestId('INV-PROJECT-DOCS-002')
    await within(docs).findByText(t['investor.project.docsEmpty'])
  })

  it('INV-PROJECT-DOCS-002: mientras cargan los documentos, un spinner', async () => {
    montarConDatos()
    vi.spyOn(api, 'listProjectDocuments').mockReturnValue(new Promise(() => {}))

    const docs = await screen.findByTestId('INV-PROJECT-DOCS-002')
    expect(within(docs).getByRole('status')).toBeTruthy()
  })

  it('INV-PROJECT-DOCS-002: documentos y fotos se separan; solo el anclado ofrece descarga', async () => {
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    montarConDatos({
      documentos: [
        documento('d1', { txid: 'tx-d1', anchorStatus: 'Confirmed' }),
        documento('d2'),
        fotoDoc('f1')
      ]
    })

    const docs = await screen.findByTestId('INV-PROJECT-DOCS-002')
    const anclado = (await within(docs).findByRole('button', { name: 'd1.pdf' })).closest(
      'article'
    )!
    const pendiente = within(docs).getByRole('button', { name: 'd2.pdf' }).closest('article')!
    expect(within(docs).queryByText('f1.jpg')).toBeNull()
    expect(anclado.textContent).toContain(t['status.verified'])
    expect(pendiente.textContent).toContain(t['status.pending'])
    expect(within(pendiente).queryByRole('button', { name: t['document.download'] })).toBeNull()

    await userEvent.click(within(anclado).getByRole('button', { name: t['document.download'] }))
    await waitFor(() => expect(clic).toHaveBeenCalled())
    expect(api.downloadEvidence).toHaveBeenCalledWith('d1')
    await waitFor(() =>
      expect(api.recordEvidenceOpen).toHaveBeenCalledExactlyOnceWith('d1', 'download')
    )
  })

  it('abrir un documento anclado lo muestra en el visor verificado, y queda registrado', async () => {
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true })
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    montarConDatos({ documentos: [documento('d1', { txid: 'tx-d1', anchorStatus: 'Confirmed' })] })

    await userEvent.click(await screen.findByRole('button', { name: 'd1.pdf' }))

    const visor = await screen.findByRole('dialog')
    expect(within(visor).getByRole('heading').textContent).toBe(t['document.category.document'])
    expect((await within(visor).findByTitle('d1.pdf')).getAttribute('src')).toBe('blob:falso')
    expect(api.recordEvidenceOpen).toHaveBeenCalledExactlyOnceWith('d1', 'document')
    expect(visor.textContent).toContain(t['status.verified'])
    await userEvent.click(within(visor).getByRole('button', { name: t['document.download'] }))
    await waitFor(() => expect(clic).toHaveBeenCalled())
  })

  it('abrir un documento sin anclar muestra el visor Pendiente, sin descarga, y Escape lo cierra', async () => {
    montarConDatos({ documentos: [documento('d2')] })

    await userEvent.click(await screen.findByRole('button', { name: 'd2.pdf' }))

    const visor = await screen.findByRole('dialog')
    expect(visor.textContent).toContain(t['status.pending'])
    expect(within(visor).queryByRole('button', { name: t['document.download'] })).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('sin fotos, tocar la portada no abre nada', async () => {
    montarConDatos()
    await screen.findByRole('heading', { name: 'Torre Norte' })

    await userEvent.click(screen.getByRole('button', { name: t['investor.unit.openGallery'] }))

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('con portada (D-099): la del proyecto, versionada, y encabeza la galería con las fotos detrás', async () => {
    montarConDatos({
      proyecto: proyectoCompleto({ coverUpdatedAt: '2026-09-30T12:00:00.000Z' }),
      documentos: [fotoDoc('f1'), fotoDoc('f2')]
    })

    await waitFor(() =>
      expect(document.querySelector('img')?.getAttribute('src')).toBe(
        '/api/v1/public/projects/p1/cover?v=2026-09-30T12%3A00%3A00.000Z'
      )
    )
    expect(api.downloadEvidence).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: t['investor.unit.openGallery'] }))

    const galeria = await screen.findByRole('dialog')
    await waitFor(() => expect(galeria.textContent).toContain('/3'))
    await userEvent.click(
      within(galeria).getByRole('button', { name: t['investor.gallery.close'] })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('sin portada pero con fotos: superficie neutra, y tocarla abre la galería de fotos', async () => {
    montarConDatos({ documentos: [fotoDoc('f1'), fotoDoc('f2')] })
    await screen.findByRole('heading', { name: 'Torre Norte' })

    expect(document.querySelector('img')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: t['investor.unit.openGallery'] }))

    const galeria = await screen.findByRole('dialog')
    await waitFor(() => expect(galeria.textContent).toContain('/2'))
  })

  it('un clic en una etapa del timeline navega a esa etapa', async () => {
    montarConDatos()

    await userEvent.click(await screen.findByRole('button', { name: 'Etapa-2' }))

    await screen.findByText('/project/$projectId/stage/$stageId')
  })

  it('"Ver el avance completo" navega al avance del proyecto', async () => {
    montarConDatos()

    await userEvent.click(
      await screen.findByRole('button', { name: t['investor.project.viewProgress'] })
    )

    await screen.findByText('/project/$projectId/progress')
  })

  it('volver lleva al listado de proyectos', async () => {
    montarConDatos()

    await userEvent.click(await screen.findByRole('button', { name: t['nav.back'] }))

    await screen.findByText('/investor/buy')
  })
})
