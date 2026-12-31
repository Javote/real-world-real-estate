import type {
  AuditLogQuery,
  CapitalByProject,
  CapitalMonthlyPoint,
  CapitalSummary,
  CreateInvitationInput,
  CreateUnitInput,
  InvestorDirectoryEntry,
  LoginRequest,
  Profile,
  ReleasePaymentInput,
  UpdateNotificationPrefsInput,
  UpdateProfileInput,
  UpdateUnitInput
} from '@plataforma/shared'
import type { EnElCable, Esquemas } from '@plataforma/shared/http-api'
import { IDEMPOTENCY_HEADER } from '@plataforma/shared/idempotencia'
import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON
} from '@simplewebauthn/browser'
import { API_BASE, ApiError, fetchConSesion } from './transporte'
import type {
  AuditEvent,
  BuildingSchematicFloor,
  BundleFiles,
  CertifierInvitation,
  ContractDocument,
  ContractRelease,
  DeveloperContract,
  DeveloperProfile,
  DeveloperProject,
  DeveloperProjectDetail,
  DeveloperProjectUnit,
  DeveloperUnit,
  InvestorContract,
  InvestorInvitation,
  InvestorUnit,
  InvestorUnitDetail,
  InvestorUnitNews,
  Invitation,
  InvitationAcceptResult,
  LoginResponse,
  MeResponse,
  MerkleProof,
  PaymentAttestation,
  ProgressRow,
  Project,
  ProjectCover,
  ProjectCreated,
  ProjectDetail,
  ProjectDocument,
  ProjectStageDetail,
  Stage,
  StageEvidenceAnchor,
  StageState,
  UserSummary
} from './types'

export { ApiError }

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchConSesion(`${API_BASE}${path}`, init)
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

async function requestBlob(path: string): Promise<Blob> {
  const res = await fetchConSesion(`${API_BASE}${path}`)
  return res.blob()
}

export function projectCoverUrl(projectId: string, coverUpdatedAt: string | null): string | null {
  if (!coverUpdatedAt) return null
  const v = new URLSearchParams({ v: coverUpdatedAt })
  return `${API_BASE}/api/v1/public/projects/${projectId}/cover?${v}`
}

export interface Paginated<T> {
  items: T[]
  nextCursor: string | null
}

function jsonInit<B>(method: string, body: B): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }
}

// Un alta lleva su clave de idempotencia (SPEC-701 R3): el reintento con la misma no crea otra vez.
function altaInit<B>(body: B, clave: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: clave },
    body: JSON.stringify(body)
  }
}

export const api = {
  login: (email: string, password: string) =>
    request<LoginResponse>(
      '/api/v1/auth/login',
      jsonInit<LoginRequest>('POST', { email, password })
    ),

  me: () => request<MeResponse>('/api/v1/auth/me'),

  listProjects: (params?: typeof Esquemas.FiltroDeProyectos.Type) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.q) q.set('q', params.q)
    if (params?.bbox) q.set('bbox', params.bbox)
    if (params?.sort) q.set('sort', params.sort)
    if (params?.city) q.set('city', params.city)
    const qs = q.toString()
    return request<Project[]>(`/api/v1/projects${qs ? `?${qs}` : ''}`)
  },

  getDeveloperKpis: () =>
    request<EnElCable<typeof Esquemas.KpisDelDeveloper>>('/api/v1/developer/kpis'),
  getCertifierKpis: () =>
    request<EnElCable<typeof Esquemas.KpisDelCertifier>>('/api/v1/certifier/kpis'),
  getCertifierAssignments: () =>
    request<EnElCable<typeof Esquemas.AsignacionDelCertifier>[]>('/api/v1/certifier/assignments'),
  getNotaryKpis: () => request<EnElCable<typeof Esquemas.NotaryKpis>>('/api/v1/notary/kpis'),
  getPilotMetrics: () =>
    request<EnElCable<typeof Esquemas.InformeDelPiloto>>('/api/v1/admin/pilot-metrics'),
  getNotaryPendingDossiers: () =>
    request<EnElCable<typeof Esquemas.PendingDossier>[]>('/api/v1/notary/dossiers/pending'),

  getProject: (id: string) => request<ProjectDetail>(`/api/v1/projects/${id}`),

  getProjectDeveloper: (id: string) =>
    request<DeveloperProfile>(`/api/v1/projects/${id}/developer`),

  setMilestoneState: (stageId: string, state: StageState) =>
    request<Stage>(
      `/api/v1/stages/${stageId}/state`,
      jsonInit<EnElCable<typeof Esquemas.TransicionDeEtapa>>('PATCH', { state })
    ),

  listDeveloperProjects: () => request<DeveloperProject[]>('/api/v1/developer/projects'),

  getDeveloperProject: (id: string) =>
    request<DeveloperProjectDetail>(`/api/v1/developer/projects/${id}`),

  uploadStageEvidence: (projectId: string, stageId: string, form: FormData) =>
    request<StageEvidenceAnchor>(
      `/api/v1/developer/projects/${projectId}/stages/${stageId}/evidence`,
      { method: 'POST', body: form }
    ),

  listAuditLog: (params?: Pick<AuditLogQuery, 'category' | 'cursor'>) => {
    const q = new URLSearchParams()
    if (params?.category) q.set('category', params.category)
    if (params?.cursor) q.set('cursor', params.cursor)
    const qs = q.toString()
    return request<Paginated<AuditEvent>>(`/api/v1/developer/audit-log${qs ? `?${qs}` : ''}`)
  },

  listOwnAuditLog: () => request<Paginated<AuditEvent>>('/api/v1/investor/audit-log?limit=100'),

  listDeveloperUnits: () => request<DeveloperUnit[]>('/api/v1/developer/units'),

  listProjectUnits: (projectId: string) =>
    request<DeveloperProjectUnit[]>(`/api/v1/developer/projects/${projectId}/units`),

  createProjectUnit: (projectId: string, unidad: CreateUnitInput, clave: string) =>
    request<DeveloperProjectUnit>(
      `/api/v1/developer/projects/${projectId}/units`,
      altaInit<CreateUnitInput>(unidad, clave)
    ),

  updateUnit: (unitId: string, cambios: UpdateUnitInput) =>
    request<DeveloperProjectUnit>(
      `/api/v1/developer/units/${unitId}`,
      jsonInit<UpdateUnitInput>('PATCH', cambios)
    ),

  listProjectContracts: (projectId: string) =>
    request<DeveloperContract[]>(`/api/v1/developer/projects/${projectId}/contracts`),

  uploadContractDocument: (contractId: string, archivo: File) => {
    const form = new FormData()
    form.append('file', archivo)
    return request<ContractDocument>(`/api/v1/developer/contracts/${contractId}/document`, {
      method: 'PUT',
      body: form
    })
  },

  confirmContractDocument: (contractId: string, sha256Hash: string) =>
    request<ContractDocument>(
      `/api/v1/investor/contracts/${contractId}/document/confirm`,
      jsonInit<EnElCable<typeof Esquemas.ConfirmarDocumentoDelContrato>>('POST', { sha256Hash })
    ),

  downloadContractDocument: (contractId: string) =>
    requestBlob(`/api/v1/contracts/${contractId}/document`),

  createInvitation: (projectId: string, invitacion: CreateInvitationInput, clave: string) =>
    request<Invitation>(
      `/api/v1/developer/projects/${projectId}/invitations`,
      altaInit<CreateInvitationInput>(invitacion, clave)
    ),

  getDeveloperProgress: () => request<ProgressRow[]>('/api/v1/developer/progress'),

  listInvestors: () => request<InvestorDirectoryEntry[]>('/api/v1/developer/investors'),

  getCapitalSummary: () => request<CapitalSummary>('/api/v1/developer/capital/summary'),

  getCapitalMonthly: () => request<CapitalMonthlyPoint[]>('/api/v1/developer/capital/monthly'),

  getCapitalByProject: () => request<CapitalByProject[]>('/api/v1/developer/capital/by-project'),

  geocodeAddress: (q: string) =>
    request<EnElCable<typeof Esquemas.PuntoEncontrado>>(
      `/api/v1/developer/geocode?${new URLSearchParams({ q })}`
    ),

  createProject: (proyecto: EnElCable<typeof Esquemas.CrearProyectoDelDeveloper>, clave: string) =>
    request<ProjectCreated>(
      '/api/v1/developer/projects',
      altaInit<EnElCable<typeof Esquemas.CrearProyectoDelDeveloper>>(proyecto, clave)
    ),

  uploadProjectCover: (projectId: string, archivo: File) => {
    const form = new FormData()
    form.append('file', archivo)
    return request<ProjectCover>(`/api/v1/developer/projects/${projectId}/cover`, {
      method: 'PUT',
      body: form
    })
  },

  listDeveloperDocuments: (status?: (typeof Esquemas.FiltroDeDocumentos.Type)['status']) => {
    const qs = status ? `?status=${status}` : ''
    return request<EnElCable<typeof Esquemas.DocumentoDelDeveloper>[]>(
      `/api/v1/developer/documents${qs}`
    )
  },

  anchorDocument: (evidenceId: string) =>
    request<StageEvidenceAnchor>(
      '/api/v1/developer/documents',
      jsonInit<EnElCable<typeof Esquemas.AnclarDocumento>>('POST', { evidenceId })
    ),

  listInvestorUnits: () => request<InvestorUnit[]>('/api/v1/investor/units'),

  listProjectDocuments: (id: string) =>
    request<ProjectDocument[]>(`/api/v1/projects/${id}/documents`),

  listProjectStages: (id: string) => request<Stage[]>(`/api/v1/projects/${id}/stages`),

  getProjectStage: (id: string, stageId: string) =>
    request<ProjectStageDetail>(`/api/v1/projects/${id}/stages/${stageId}`),

  getBuildingSchematic: (id: string) =>
    request<BuildingSchematicFloor[]>(`/api/v1/projects/${id}/building-schematic`),

  listFavorites: () => request<Project[]>('/api/v1/investor/favorites'),

  addFavorite: (projectId: string) =>
    request<void>(`/api/v1/investor/favorites/${projectId}`, { method: 'POST' }),

  removeFavorite: (projectId: string) =>
    request<void>(`/api/v1/investor/favorites/${projectId}`, { method: 'DELETE' }),

  getInvestorUnit: (id: string) => request<InvestorUnitDetail>(`/api/v1/investor/units/${id}`),

  getInvestorUnitNews: (id: string) =>
    request<InvestorUnitNews[]>(`/api/v1/investor/units/${id}/news`),

  getInvestorContract: (unitId: string) =>
    request<InvestorContract>(`/api/v1/investor/contracts/${unitId}`),

  listContractReleases: (contractId: string) =>
    request<ContractRelease[]>(`/api/v1/contracts/${contractId}/releases`),

  releasePayment: (contractId: string, stageNumber: number, amountMinorUnits: number) =>
    request<PaymentAttestation>(
      `/api/v1/developer/contracts/${contractId}/releases/${stageNumber}`,
      jsonInit<ReleasePaymentInput>('POST', { amountMinorUnits })
    ),

  getUnitDossier: (id: string) =>
    request<EnElCable<typeof Esquemas.Dossier>>(`/api/v1/investor/units/${id}/dossier`),

  exportUnitDossier: (id: string): Promise<Blob> =>
    requestBlob(`/api/v1/investor/units/${id}/dossier/export.pdf`),

  shareUnitDossier: (id: string) =>
    request<EnElCable<typeof Esquemas.DossierCompartido>>(
      `/api/v1/investor/units/${id}/dossier/share`,
      { method: 'POST' }
    ),

  getPublicDossier: (shareToken: string) =>
    request<EnElCable<typeof Esquemas.DossierPublico>>(`/api/v1/public/dossier/${shareToken}`),

  respondNpsSurvey: (token: string, respuesta: EnElCable<typeof Esquemas.ResponderEncuesta>) =>
    request<void>(
      `/api/v1/investor/surveys/${token}/respond`,
      jsonInit<EnElCable<typeof Esquemas.ResponderEncuesta>>('POST', respuesta)
    ),

  getBundleFiles: (bundleId: string) => request<BundleFiles>(`/api/v1/evidence/${bundleId}/files`),

  getMerkleProof: (bundleId: string, fileHash: string) =>
    request<MerkleProof>(`/api/v1/evidence/${bundleId}/proof/${fileHash}`),

  getInvitation: (id: string) => request<InvestorInvitation>(`/api/v1/investor/invitations/${id}`),

  acceptInvitation: (id: string) =>
    request<InvitationAcceptResult>(
      `/api/v1/investor/invitations/${id}/accept`,
      jsonInit('POST', {})
    ),

  declineInvitation: (id: string) =>
    request<void>(`/api/v1/investor/invitations/${id}/decline`, { method: 'POST' }),

  listNotifications: (filtro: EnElCable<typeof Esquemas.FiltroDeNotificaciones> = {}) => {
    const qs = new URLSearchParams(filtro).toString()
    return request<EnElCable<typeof Esquemas.Notificacion>[]>(
      `/api/v1/investor/notifications${qs ? `?${qs}` : ''}`
    )
  },

  markNotificationRead: (id: string) =>
    request<void>(`/api/v1/notifications/${id}/read`, { method: 'PATCH' }),

  getUnreadCount: () =>
    request<EnElCable<typeof Esquemas.NoLeidas>>('/api/v1/notifications/unread-count'),

  listOpenDisputes: (projectId: string) =>
    request<EnElCable<typeof Esquemas.Disputa>[]>(
      `/api/v1/disputes?${new URLSearchParams({ projectId, status: 'Open' })}`
    ),

  openDispute: (disputa: EnElCable<typeof Esquemas.AbrirDisputa>) =>
    request<EnElCable<typeof Esquemas.Disputa>>('/api/v1/disputes', jsonInit('POST', disputa)),

  resolveDispute: ({
    id,
    ...resolucion
  }: EnElCable<typeof Esquemas.ResolverDisputa> & { id: string }) =>
    request<EnElCable<typeof Esquemas.Disputa>>(
      `/api/v1/disputes/${id}/resolve`,
      jsonInit('POST', resolucion)
    ),

  getCertifierStage: (stageId: string) =>
    request<EnElCable<typeof Esquemas.EtapaDelCertifier>>(`/api/v1/certifier/stages/${stageId}`),

  certifyStage: (stageId: string) =>
    request<{ anchor: { txid: string | null; status: string } }>(
      `/api/v1/certifier/stages/${stageId}/certify`,
      jsonInit('POST', {})
    ),

  observeStage: (stageId: string, note: string) =>
    request<{ anchor: { txid: string | null; status: string } }>(
      `/api/v1/certifier/stages/${stageId}/observe`,
      jsonInit<EnElCable<typeof Esquemas.ObservarEtapa>>('POST', { note })
    ),

  listCertificates: (cursor?: string) =>
    request<EnElCable<typeof Esquemas.PaginaDeCertificados>>(
      `/api/v1/certifier/certificates${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`
    ),

  listUsers: () => request<UserSummary[]>('/api/v1/users'),

  listProjectCertifierInvitations: (projectId: string) =>
    request<CertifierInvitation[]>(`/api/v1/projects/${projectId}/certifier-invitations`),

  inviteCertifier: (projectId: string, certifierId: string) =>
    request<CertifierInvitation>(
      `/api/v1/projects/${projectId}/certifier-invitations`,
      jsonInit<EnElCable<typeof Esquemas.InvitarCertifier>>('POST', { certifierId })
    ),

  getMyCertifierInvitations: () => request<CertifierInvitation[]>('/api/v1/certifier/invitations'),

  acceptCertifierInvitation: (id: string) =>
    request<CertifierInvitation>(
      `/api/v1/certifier/invitations/${id}/accept`,
      jsonInit('POST', {})
    ),

  declineCertifierInvitation: (id: string) =>
    request<CertifierInvitation>(
      `/api/v1/certifier/invitations/${id}/decline`,
      jsonInit('POST', {})
    ),

  // Los sirve el HttpApi (E3, E4): el cliente fino de D2, con el tipo del cable del mismo esquema.
  getDossier: (dossierId: string) =>
    request<EnElCable<typeof Esquemas.Dossier>>(`/api/v1/notary/dossiers/${dossierId}`),

  getDossierSections: (dossierId: string) =>
    request<EnElCable<typeof Esquemas.SeccionesDelDossier>>(
      `/api/v1/notary/dossiers/${dossierId}/sections`
    ),

  reviewDossierSection: (dossierId: string, visto: EnElCable<typeof Esquemas.RevisarSeccion>) =>
    request<EnElCable<typeof Esquemas.SeccionesDelDossier>>(
      `/api/v1/notary/dossiers/${dossierId}/sections`,
      jsonInit<EnElCable<typeof Esquemas.RevisarSeccion>>('POST', visto)
    ),

  downloadNotaryContractDocument: (contractId: string) =>
    requestBlob(`/api/v1/notary/contracts/${contractId}/document`),

  signDossier: (dossierId: string, masterHash: string) =>
    request<EnElCable<typeof Esquemas.FirmaDelDossier>>(
      `/api/v1/notary/dossiers/${dossierId}/sign`,
      jsonInit('POST', { masterHash })
    ),

  rejectDossier: (dossierId: string, note: string, masterHash: string) =>
    request<EnElCable<typeof Esquemas.RechazoDelDossier>>(
      `/api/v1/notary/dossiers/${dossierId}/reject`,
      jsonInit('POST', { note, masterHash })
    ),

  listSignatures: (cursor?: string) =>
    request<EnElCable<typeof Esquemas.PaginaDeFirmas>>(
      `/api/v1/notary/signatures${cursor ? `?${new URLSearchParams({ cursor })}` : ''}`
    ),

  getProfile: () => request<Profile>('/api/v1/profile'),

  updateProfile: (fullName: string) =>
    request<Profile>('/api/v1/profile', jsonInit<UpdateProfileInput>('PATCH', { fullName })),

  updateNotificationPrefs: (prefs: UpdateNotificationPrefsInput) =>
    request<Profile>(
      '/api/v1/profile/notifications',
      jsonInit<UpdateNotificationPrefsInput>('PATCH', prefs)
    ),

  listPasskeys: () => request<EnElCable<typeof Esquemas.Passkey>[]>('/api/v1/passkeys'),

  passkeyRegistrationOptions: () =>
    request<PublicKeyCredentialCreationOptionsJSON>('/api/v1/passkeys/registration-options', {
      method: 'POST'
    }),

  registerPasskey: (respuesta: RegistrationResponseJSON) =>
    request<EnElCable<typeof Esquemas.Passkey>>(
      '/api/v1/passkeys',
      jsonInit<RegistrationResponseJSON>('POST', respuesta)
    ),

  getWallet: () => request<EnElCable<typeof Esquemas.WalletPropia>>('/api/v1/wallets'),

  requestWalletChallenge: () =>
    request<EnElCable<typeof Esquemas.MensajeParaLaWallet>>('/api/v1/wallets/challenge', {
      method: 'POST'
    }),

  linkWallet: (firma: EnElCable<typeof Esquemas.VincularWallet>) =>
    request<EnElCable<typeof Esquemas.Wallet>>(
      '/api/v1/wallets',
      jsonInit<EnElCable<typeof Esquemas.VincularWallet>>('POST', firma)
    ),

  revokeWallet: (id: string) => request<void>(`/api/v1/wallets/${id}`, { method: 'DELETE' }),

  revokePasskey: (id: string) => request<void>(`/api/v1/passkeys/${id}`, { method: 'DELETE' }),

  downloadEvidence: (evidenceId: string): Promise<Blob> =>
    requestBlob(`/api/v1/evidence/${evidenceId}/download`),

  recordUnitOpen: (unitId: string) =>
    request<void>(`/api/v1/investor/units/${unitId}/opens`, { method: 'POST' }),

  recordStageOpen: (stageId: string) =>
    request<void>(`/api/v1/stages/${stageId}/opens`, { method: 'POST' }),

  recordEvidenceOpen: (evidenceId: string, view: 'document' | 'proof' | 'download') =>
    request<void>(`/api/v1/evidence/${evidenceId}/opens`, jsonInit('POST', { view }))
}
