import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

type Api = typeof import('./port').api
type Port = typeof import('./port')
type Caso = (() => unknown)[]

const ORIGEN = 'https://api.contract-test.example'

interface Operacion {
  parameters?: { name: string; in: string }[]
  requestBody?: { content: Record<string, { schema?: EsquemaJson }> }
}
interface EsquemaJson {
  type?: string
  properties?: Record<string, unknown>
  required?: string[]
}

const DOC = JSON.parse(
  readFileSync(resolve(process.cwd(), '../api/api-docs/propnexus.openapi.json'), 'utf8')
) as { paths: Record<string, Record<string, Operacion>> }

const PLANTILLAS = Object.keys(DOC.paths)
  .map((plantilla) => ({
    plantilla,
    parametros: (plantilla.match(/\{/g) ?? []).length,
    regex: new RegExp(
      `^${plantilla.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '[^/]+')}$`
    )
  }))
  .sort((a, b) => a.parametros - b.parametros)

interface Captura {
  metodo: string
  url: URL
  cuerpo: unknown
  multipart: boolean
  headers: string[]
}

// Los que manda todo pedido: el resto, cada operación los declara como parámetro `in: header`.
const HEADERS_DE_TODOS = new Set(['content-type', 'authorization'])

let capturas: Captura[] = []
let api: Api
let projectCoverUrl: Port['projectCoverUrl']

beforeAll(async () => {
  vi.stubEnv('VITE_API_ORIGIN', ORIGEN)
  vi.resetModules()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const multipart = init.body instanceof FormData
      capturas.push({
        metodo: (init.method ?? 'GET').toUpperCase(),
        url: new URL(url, 'http://relativa.invalid'),
        cuerpo: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
        multipart,
        headers: [...new Headers(init.headers).keys()].map((h) => h.toLowerCase())
      })
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
  )
  const port = await import('./port')
  api = port.api
  projectCoverUrl = port.projectCoverUrl
})

afterAll(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const CASOS: Record<keyof Api, Caso> = {
  login: [() => api.login('a@b.co', 'x')],
  me: [() => api.me()],
  listProjects: [
    () => api.listProjects(),
    () =>
      api.listProjects({ status: 'in_progress', q: 'x', bbox: '0,0,1,1', sort: 'name', city: 'c' })
  ],
  getDeveloperKpis: [() => api.getDeveloperKpis()],
  getDossier: [() => api.getDossier('d1')],
  getNotaryKpis: [() => api.getNotaryKpis()],
  getNotaryPendingDossiers: [() => api.getNotaryPendingDossiers()],
  getUnitDossier: [() => api.getUnitDossier('u1')],
  getPublicDossier: [() => api.getPublicDossier('a'.repeat(64))],
  listSignatures: [() => api.listSignatures(), () => api.listSignatures('k1')],
  getWallet: [() => api.getWallet()],
  requestWalletChallenge: [() => api.requestWalletChallenge()],
  linkWallet: [() => api.linkWallet({ message: 'm', address: 'ab', signature: 'cd', key: 'ef' })],
  revokeWallet: [() => api.revokeWallet('w1')],
  getDossierSections: [() => api.getDossierSections('d1')],
  reviewDossierSection: [
    () =>
      api.reviewDossierSection('d1', {
        section: 'legal',
        masterHash: 'a'.repeat(64),
        contractSha256: null
      })
  ],
  downloadNotaryContractDocument: [() => api.downloadNotaryContractDocument('c1')],
  signDossier: [() => api.signDossier('d1', 'a'.repeat(64))],
  rejectDossier: [() => api.rejectDossier('d1', 'falta el plano', 'a'.repeat(64))],
  shareUnitDossier: [() => api.shareUnitDossier('u1')],
  getCertifierKpis: [() => api.getCertifierKpis()],
  getCertifierAssignments: [() => api.getCertifierAssignments()],
  getPilotMetrics: [() => api.getPilotMetrics()],
  listNotifications: [
    () => api.listNotifications(),
    () => api.listNotifications({ unitId: 'u1', category: 'stage' })
  ],
  markNotificationRead: [() => api.markNotificationRead('n1')],
  getUnreadCount: [() => api.getUnreadCount()],
  listOpenDisputes: [() => api.listOpenDisputes('p1')],
  openDispute: [() => api.openDispute({ stageId: 's1', reason: 'No corresponde' })],
  resolveDispute: [
    () => api.resolveDispute({ id: 'd1', outcome: 'Dismissed', resolution: 'Listo' })
  ],
  getProject: [() => api.getProject('p1')],
  getProjectDeveloper: [() => api.getProjectDeveloper('p1')],
  setMilestoneState: [() => api.setMilestoneState('s1', 'InProgress')],
  listDeveloperProjects: [() => api.listDeveloperProjects()],
  getDeveloperProject: [() => api.getDeveloperProject('p1')],
  uploadStageEvidence: [() => api.uploadStageEvidence('p1', 's1', new FormData())],
  listAuditLog: [() => api.listAuditLog(), () => api.listAuditLog({ category: 'c', cursor: 'k' })],
  listOwnAuditLog: [() => api.listOwnAuditLog()],
  listDeveloperUnits: [() => api.listDeveloperUnits()],
  listProjectUnits: [() => api.listProjectUnits('p1')],
  createProjectUnit: [() => api.createProjectUnit('p1', { unitReference: 'A-1' }, 'k1')],
  updateUnit: [() => api.updateUnit('u1', { floor: 2 })],
  listProjectContracts: [() => api.listProjectContracts('p1')],
  uploadContractDocument: [
    () => api.uploadContractDocument('c1', new File(['x'], 'c.pdf', { type: 'application/pdf' }))
  ],
  confirmContractDocument: [() => api.confirmContractDocument('c1', 'ab'.repeat(32))],
  downloadContractDocument: [() => api.downloadContractDocument('c1')],
  createInvitation: [
    () =>
      api.createInvitation(
        'p1',
        {
          unitId: 'u1',
          investorEmail: 'a@b.co',
          amountMinorUnits: 100,
          currency: 'USD'
        },
        'k1'
      )
  ],
  getDeveloperProgress: [() => api.getDeveloperProgress()],
  listInvestors: [() => api.listInvestors()],
  getCapitalSummary: [() => api.getCapitalSummary()],
  getCapitalMonthly: [() => api.getCapitalMonthly()],
  getCapitalByProject: [() => api.getCapitalByProject()],
  uploadProjectCover: [
    () => api.uploadProjectCover('p1', new File(['x'], 'render.png', { type: 'image/png' }))
  ],
  createProject: [
    () => api.createProject({ name: 'n', slug: 's', latitude: -34.6, longitude: -58.4 }, 'k1')
  ],
  geocodeAddress: [() => api.geocodeAddress('Av. del Libertador 7200')],
  listDeveloperDocuments: [
    () => api.listDeveloperDocuments(),
    () => api.listDeveloperDocuments('pending')
  ],
  anchorDocument: [() => api.anchorDocument('e1')],
  listInvestorUnits: [() => api.listInvestorUnits()],
  listProjectDocuments: [() => api.listProjectDocuments('p1')],
  listProjectStages: [() => api.listProjectStages('p1')],
  getProjectStage: [() => api.getProjectStage('p1', 's1')],
  getBuildingSchematic: [() => api.getBuildingSchematic('p1')],
  listFavorites: [() => api.listFavorites()],
  addFavorite: [() => api.addFavorite('p1')],
  removeFavorite: [() => api.removeFavorite('p1')],
  getInvestorUnit: [() => api.getInvestorUnit('u1')],
  getInvestorUnitNews: [() => api.getInvestorUnitNews('u1')],
  getInvestorContract: [() => api.getInvestorContract('u1')],
  listContractReleases: [() => api.listContractReleases('c1')],
  releasePayment: [() => api.releasePayment('c1', 1, 100)],
  exportUnitDossier: [() => api.exportUnitDossier('u1')],
  respondNpsSurvey: [
    () => api.respondNpsSurvey('tok', { score: 9 }),
    () => api.respondNpsSurvey('tok', { score: 3, comment: 'nota' })
  ],
  getBundleFiles: [() => api.getBundleFiles('b1')],
  getMerkleProof: [() => api.getMerkleProof('b1', 'ab'.repeat(32))],
  getInvitation: [() => api.getInvitation('i1')],
  acceptInvitation: [() => api.acceptInvitation('i1')],
  declineInvitation: [() => api.declineInvitation('i1')],
  getCertifierStage: [() => api.getCertifierStage('s1')],
  certifyStage: [() => api.certifyStage('s1')],
  listUsers: [() => api.listUsers()],
  listProjectCertifierInvitations: [() => api.listProjectCertifierInvitations('p1')],
  inviteCertifier: [() => api.inviteCertifier('p1', 'u1')],
  getMyCertifierInvitations: [() => api.getMyCertifierInvitations()],
  acceptCertifierInvitation: [() => api.acceptCertifierInvitation('i1')],
  declineCertifierInvitation: [() => api.declineCertifierInvitation('i1')],
  observeStage: [() => api.observeStage('s1', 'nota')],
  listCertificates: [() => api.listCertificates(), () => api.listCertificates('k')],
  getProfile: [() => api.getProfile()],
  updateProfile: [() => api.updateProfile('Nombre')],
  updateNotificationPrefs: [() => api.updateNotificationPrefs({})],
  listPasskeys: [() => api.listPasskeys()],
  passkeyRegistrationOptions: [() => api.passkeyRegistrationOptions()],
  registerPasskey: [() => api.registerPasskey({} as never)],
  revokePasskey: [() => api.revokePasskey('k1')],
  downloadEvidence: [() => api.downloadEvidence('e1')],
  recordUnitOpen: [() => api.recordUnitOpen('u1')],
  recordStageOpen: [() => api.recordStageOpen('s1')],
  recordEvidenceOpen: [() => api.recordEvidenceOpen('e1', 'document')]
}

async function capturar(llamada: () => unknown): Promise<Captura> {
  capturas = []
  await llamada()
  expect(capturas, 'el método debe hacer exactamente un fetch').toHaveLength(1)
  return capturas[0] as Captura
}

describe('ApiPort contra el OpenAPI de la API', () => {
  it('CASOS cubre exactamente los métodos de `api`', () => {
    expect(Object.keys(CASOS).sort()).toEqual(Object.keys(api).sort())
  })

  for (const [metodo, llamadas] of Object.entries(CASOS)) {
    llamadas.forEach((llamada, i) => {
      it(`${metodo} #${i + 1}: verbo, path, filtros y cuerpo existen en el contrato`, async () => {
        const c = await capturar(llamada)

        expect(c.url.origin, 'la URL tiene que salir de VITE_API_ORIGIN').toBe(ORIGEN)

        const ruta = PLANTILLAS.find((p) => p.regex.test(c.url.pathname))
        expect(ruta, `${c.metodo} ${c.url.pathname} no existe en el OpenAPI`).toBeDefined()

        const operacion = DOC.paths[ruta?.plantilla ?? '']?.[c.metodo.toLowerCase()]
        expect(
          operacion,
          `${c.url.pathname} existe pero no acepta ${c.metodo} (la API la declara con otro verbo)`
        ).toBeDefined()

        const declarados = (operacion?.parameters ?? [])
          .filter((p) => p.in === 'query')
          .map((p) => p.name)
        const headersDeclarados = (operacion?.parameters ?? [])
          .filter((p) => p.in === 'header')
          .map((p) => p.name.toLowerCase())
        for (const header of c.headers.filter((h) => !HEADERS_DE_TODOS.has(h))) {
          expect(
            headersDeclarados,
            `el header "${header}" no está declarado en ${ruta?.plantilla}`
          ).toContain(header)
        }

        for (const clave of c.url.searchParams.keys()) {
          expect(
            declarados,
            `el filtro "${clave}" no está declarado en ${ruta?.plantilla}`
          ).toContain(clave)
        }

        if (c.multipart) {
          expect(operacion?.requestBody, 'la ruta no declara cuerpo').toBeDefined()
          return
        }
        if (c.cuerpo === undefined || Object.keys(c.cuerpo as object).length === 0) return

        const esquema = operacion?.requestBody?.content['application/json']?.schema
        expect(esquema, `${c.metodo} ${ruta?.plantilla} no declara un cuerpo JSON`).toBeDefined()
        const enviadas = Object.keys(c.cuerpo as object)
        if (esquema?.properties) {
          for (const clave of enviadas) {
            expect(
              Object.keys(esquema.properties),
              `el campo "${clave}" no existe en el cuerpo de ${ruta?.plantilla}`
            ).toContain(clave)
          }
        }
        for (const clave of esquema?.required ?? []) {
          expect(enviadas, `falta el campo obligatorio "${clave}"`).toContain(clave)
        }
      })
    })
  }
})

describe('projectCoverUrl (D-099): la URL que pide el <img>, sin fetch', () => {
  it('apunta a una ruta GET del contrato, en el origen de la API, con `v` declarado', () => {
    const url = new URL(projectCoverUrl('p1', '2026-09-30T12:00:00.000Z') ?? '')
    expect(url.origin).toBe(ORIGEN)
    expect(url.searchParams.get('v')).toBe('2026-09-30T12:00:00.000Z')

    const ruta = PLANTILLAS.find((p) => p.regex.test(url.pathname))
    const operacion = DOC.paths[ruta?.plantilla ?? '']?.get
    expect(operacion, `${url.pathname} no existe como GET en el OpenAPI`).toBeDefined()
    expect((operacion?.parameters ?? []).map((p) => p.name)).toContain('v')
  })

  it('sin portada no hay URL', () => {
    expect(projectCoverUrl('p1', null)).toBeNull()
  })
})
