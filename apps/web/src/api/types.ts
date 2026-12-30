import type {
  AcceptInvitationResult,
  AuditAction,
  AuditEntityType,
  ContractRelease as ContractReleaseShared,
  DeveloperContract as DeveloperContractShared,
  DeveloperUnitDirectoryEntry,
  EvidenceResponse,
  EvidenceType as EvidenceTypeShared,
  InvestorContract as InvestorContractShared,
  InvestorInvitationDetail,
  InvestorUnitDetail as InvestorUnitDetailShared,
  InvestorUnitListItem,
  InvestorUnitStage as InvestorUnitStageShared,
  InvitationResponse,
  PaymentAttestationResponse,
  ProjectStatus as ProjectStatusShared,
  Serialized,
  StageResponse,
  StageState,
  UnitNewsEvent,
  UnitResponse,
  UserRole,
  UserSummary as UserSummaryShared
} from '@plataforma/shared'
import type { EnElCable, Esquemas } from '@plataforma/shared/http-api'

export type { LoginResponse, MeResponse, SessionUser, UserRole } from '@plataforma/shared'

export type { StageState }
export type ProjectStatus = ProjectStatusShared
export type EvidenceType = EvidenceTypeShared

export type Stage = Serialized<StageResponse>

export type Project = EnElCable<typeof Esquemas.ProyectoConEtapas>

export type ProjectCreated = EnElCable<typeof Esquemas.ProyectoCreado>

export type ProjectCover = EnElCable<typeof Esquemas.PortadaCargada>

export type ContractDocument = EnElCable<typeof Esquemas.DocumentoDelContrato>

export type ProjectDetail = EnElCable<typeof Esquemas.ProyectoConDetalle>

export type UserSummary = Serialized<UserSummaryShared>

export type CertifierInvitation = EnElCable<typeof Esquemas.InvitacionACertificar>

export type Evidence = Serialized<EvidenceResponse> & {
  stage?: Stage | null
  uploadedBy?: { id: string; email: string; fullName: string }
}

export type DeveloperProject = EnElCable<typeof Esquemas.ProyectoConAvance>

export type DeveloperProjectDetail = EnElCable<typeof Esquemas.ProyectoDelDeveloper>

export type DeveloperProfile = EnElCable<typeof Esquemas.PerfilDelDeveloper>

export type StageEvidenceAnchor = EnElCable<typeof Esquemas.EvidenciaSubida>

export interface AuditEvent {
  id: string
  action: AuditAction
  entityType: AuditEntityType
  entityId: string
  metadataJson: string | null
  createdAt: string
  actorName: string | null
  actorRole: UserRole | null
}

export type DeveloperUnit = Serialized<DeveloperUnitDirectoryEntry>

export type DeveloperProjectUnit = Serialized<UnitResponse>

export type Invitation = Serialized<InvitationResponse>

export type DeveloperContract = Serialized<DeveloperContractShared>

export type InvestorUnit = Serialized<InvestorUnitListItem>

export type ProjectDocument = EnElCable<typeof Esquemas.DocumentoDelProyecto>

export type ProjectStageDetail = EnElCable<typeof Esquemas.EtapaDelProyecto>

export type BuildingSchematicFloor = EnElCable<typeof Esquemas.PisoDelEdificio>

export type InvestorUnitStage = Serialized<InvestorUnitStageShared>

export type InvestorUnitDetail = Serialized<InvestorUnitDetailShared>

export type InvestorUnitNews = Serialized<UnitNewsEvent>

export type InvestorContract = Serialized<InvestorContractShared>

export type ContractRelease = Serialized<ContractReleaseShared>

export type PaymentAttestation = Serialized<PaymentAttestationResponse>

export type BundleFiles = EnElCable<typeof Esquemas.ArchivosDelPaquete>

export type MerkleProof = EnElCable<typeof Esquemas.PruebaDeEvidencia>

export type InvestorInvitation = Serialized<InvestorInvitationDetail>

export type InvitationAcceptResult = Serialized<AcceptInvitationResult>

export type ProgressRow = EnElCable<typeof Esquemas.AvanceDeLaEtapa>
