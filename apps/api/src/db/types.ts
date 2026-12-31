import type {
  DisputeOutcome,
  DisputeStatus,
  EvidenceType,
  MembershipRole,
  NpsTriggerEvent,
  OnChainEventStatus,
  OnChainEventType,
  ProjectStatus,
  StageState
} from "@plataforma/shared";
import type { ColumnType, Generated, Selectable } from "../lib/kysely.js";

export const USER_ROLES = ["admin", "developer", "buyer", "verifier", "notary"] as const;
export {
  EVIDENCE_TYPES,
  MEMBERSHIP_ROLES,
  ONCHAIN_EVENT_STATUSES,
  ONCHAIN_EVENT_TYPES,
  PROJECT_STATUSES,
  STAGE_STATES
} from "@plataforma/shared";

export type UserRole = (typeof USER_ROLES)[number];
export type {
  EvidenceType,
  MembershipRole,
  OnChainEventStatus,
  OnChainEventType,
  ProjectStatus,
  StageState
};

type SqliteBoolean = ColumnType<boolean, boolean | number, boolean | number>;
// Las columnas booleanas que agregó Better Auth tienen default en la base: un `INSERT` las puede omitir.
type SqliteBooleanConDefault = ColumnType<boolean, boolean | number | undefined, boolean | number>;
type SqliteTimestamp = ColumnType<Date, Date | number, Date | number>;
type SqliteTimestampSinCoercion = ColumnType<number, Date | number, Date | number>;
// Una entera con `DEFAULT` en la base: el insert la puede omitir.
type SqliteEnteroConDefault = ColumnType<number, number | undefined, number>;
type GeneratedId = Generated<string>;

export interface UserTable {
  id: GeneratedId;
  email: string;
  role: UserRole;
  fullName: string;
  isActive: SqliteBoolean;
  notificationPrefsJson: string | null;
  createdAt: SqliteTimestamp;
  updatedAt: SqliteTimestamp;
  emailVerified: SqliteBooleanConDefault;
  image: string | null;
  banned: SqliteBooleanConDefault | null;
  banReason: string | null;
  banExpires: string | null;
}

// Las tablas de Better Auth (`platform/better-auth.ts`) guardan las fechas como texto ISO: las escribe
// y las lee él. La credencial vive en `Account` (`providerId = 'credential'`), nunca en `User`.
type FechaIso = string;

export interface SessionTable {
  id: string;
  expiresAt: FechaIso;
  token: string;
  createdAt: FechaIso;
  updatedAt: FechaIso;
  ipAddress: string | null;
  userAgent: string | null;
  userId: string;
  impersonatedBy: string | null;
}

export interface AccountTable {
  id: string;
  accountId: string;
  providerId: string;
  userId: string;
  accessToken: string | null;
  refreshToken: string | null;
  idToken: string | null;
  accessTokenExpiresAt: FechaIso | null;
  refreshTokenExpiresAt: FechaIso | null;
  scope: string | null;
  password: string | null;
  createdAt: FechaIso;
  updatedAt: FechaIso;
}

export interface VerificationTable {
  id: string;
  identifier: string;
  value: string;
  expiresAt: FechaIso;
  createdAt: FechaIso;
  updatedAt: FechaIso;
}

export interface ApiKeyTable {
  id: string;
  configId: string;
  name: string | null;
  start: string | null;
  referenceId: string;
  prefix: string | null;
  key: string;
  refillInterval: number | null;
  refillAmount: number | null;
  lastRefillAt: FechaIso | null;
  enabled: number | null;
  rateLimitEnabled: number | null;
  rateLimitTimeWindow: number | null;
  rateLimitMax: number | null;
  requestCount: number | null;
  remaining: number | null;
  lastRequest: FechaIso | null;
  expiresAt: FechaIso | null;
  createdAt: FechaIso;
  updatedAt: FechaIso;
  permissions: string | null;
  metadata: string | null;
}

export interface OrganizationTable {
  id: GeneratedId;
  name: string;
  slug: string;
  bio: string | null;
  foundedYear: number | null;
  createdAt: SqliteTimestamp;
  updatedAt: SqliteTimestamp;
}

export interface ProjectTable {
  id: GeneratedId;
  name: string;
  slug: string;
  address: string | null;
  city: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  totalUnits: number;
  estimatedDelivery: SqliteTimestamp | null;
  organizationId: string | null;
  coverUpdatedAt: SqliteTimestamp | null;
  createdAt: SqliteTimestamp;
  updatedAt: SqliteTimestamp;
}

export interface ProjectCoverTable {
  projectId: string;
  storageRef: string;
  mimeType: string;
  sizeBytes: number;
  uploadedById: string | null;
  updatedAt: SqliteTimestamp;
}

export interface ProjectMemberTable {
  id: GeneratedId;
  userId: string;
  projectId: string;
  membershipRole: MembershipRole;
  createdAt: SqliteTimestamp;
}

export interface StageTable {
  id: GeneratedId;
  projectId: string;
  name: string;
  sequenceOrder: number;
  state: StageState;
  validationCritical: SqliteBoolean;
  /** Peso en el avance, en puntos básicos (D-112). La base pone 1000 si no se dice. */
  weightBps: SqliteEnteroConDefault;
  certifiedAt: SqliteTimestamp | null;
  certifiedById: string | null;
  createdAt: SqliteTimestamp;
  updatedAt: SqliteTimestamp;
}

/** La política del hilo v2 de una etapa (D-112). Sin fila, el hilo es v1. */
export interface StagePolicyTable {
  stageId: string;
  /** JSON de `firmantesDeLaEtapaSchema`: un conjunto ausente es el operador. */
  signers: string;
  /** POSIX ms del plazo; 0, sin plazo. */
  deadline: SqliteEnteroConDefault;
  createdAt: SqliteTimestamp;
}

export interface EvidenceTable {
  id: GeneratedId;
  projectId: string;
  stageId: string | null;
  uploadedById: string;
  evidenceType: EvidenceType;
  category: string;
  authoritative: SqliteBoolean;
  issuingAuthority: string | null;
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  sha256Hash: string;
  signatureId: string | null;
  /** La hora y el GPS (en millonésimas de grado) que la foto declara: editables, sin verificar. */
  photoTakenAt: string | null;
  photoLatitudeE6: number | null;
  photoLongitudeE6: number | null;
  uploadedAt: SqliteTimestamp;
  createdAt: SqliteTimestamp;
  updatedAt: SqliteTimestamp;
}

/** Una credencial WebAuthn (D-112). La clave pública queda al revocarla: re-verifica las firmas viejas. */
export interface PasskeyTable {
  id: string;
  userId: string;
  /** base64url, como lo manda el navegador. */
  credentialId: string;
  /** La clave COSE, en base64url. */
  publicKey: string;
  counter: SqliteEnteroConDefault;
  /** JSON con los `AuthenticatorTransportFuture`, o null. */
  transports: string | null;
  createdAt: SqliteTimestamp;
  lastUsedAt: SqliteTimestampSinCoercion | null;
  revokedAt: SqliteTimestampSinCoercion | null;
}

export interface PasskeyChallengeTable {
  challenge: string;
  userId: string;
  expiresAt: SqliteTimestampSinCoercion;
}

/** La aserción WebAuthn de un lote de evidencia, entera y en base64url. */
/** La wallet con que una persona firma (SPEC-902 G2-1). La vigente es la que no tiene `revokedAt`. */
export interface WalletTable {
  id: GeneratedId;
  userId: string;
  keyHash: string;
  address: string;
  createdAt: SqliteTimestamp;
  revokedAt: SqliteTimestampSinCoercion | null;
}

export interface WalletChallengeTable {
  message: string;
  userId: string;
  expiresAt: SqliteTimestampSinCoercion;
}

export interface EvidenceSignatureTable {
  id: string;
  passkeyId: string;
  userId: string;
  stageId: string;
  challenge: string;
  /** JSON con los hashes del pedido, en orden (SPEC-902). Nulo en las firmas anteriores a la 0023. */
  sha256Hashes: string | null;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
  createdAt: SqliteTimestamp;
}

export interface AuditLogTable {
  id: GeneratedId;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadataJson: string | null;
  createdAt: SqliteTimestamp;
  canal: Generated<"web" | "agente">;
}

export interface OnChainEventTable {
  id: GeneratedId;
  projectId: string;
  stageId: string | null;
  evidenceId: string | null;
  referenceId: string | null;
  eventIndex: number;
  eventType: OnChainEventType;
  fromState: StageState | null;
  toState: StageState | null;
  commitment: string | null;
  status: OnChainEventStatus;
  txid: string | null;
  network: string | null;
  outputRef: string | null;
  blockTimestamp: SqliteTimestamp | null;
  createdAt: SqliteTimestamp;
  updatedAt: SqliteTimestamp;
}

export interface SimulatedLedgerUtxoTable {
  outputRef: string;
  assetName: string;
  datumJson: string;
  spentByTxid: string | null;
  createdAt: SqliteTimestamp;
}

export interface SimulatedLedgerBlockTable {
  txid: string;
  blockAt: number;
}

export interface EvidenceBundleTable {
  id: GeneratedId;
  projectId: string;
  stageId: string;
  commitmentHash: string;
  createdById: string | null;
  createdAt: SqliteTimestamp;
}

export interface EvidenceBundleItemTable {
  bundleId: string;
  evidenceId: string;
  sha256Hash: string;
}

export interface FavoriteTable {
  userId: string;
  projectId: string;
  createdAt: SqliteTimestamp;
}

export interface UnitTable {
  id: GeneratedId;
  projectId: string;
  unitReference: string;
  status: string;
  floor: number | null;
  sizeM2: number | null;
  priceMinorUnits: number | null;
  currency: string | null;
  investorId: string | null;
  createdAt: SqliteTimestamp;
  updatedAt: SqliteTimestamp;
}

export interface InvitationTable {
  id: GeneratedId;
  projectId: string;
  unitId: string;
  investorEmail: string;
  amountMinorUnits: number;
  currency: string;
  status: string;
  createdById: string | null;
  createdAt: SqliteTimestamp;
  respondedAt: SqliteTimestampSinCoercion | null;
}

export interface CertifierInvitationTable {
  id: GeneratedId;
  projectId: string;
  certifierId: string;
  status: string;
  createdById: string | null;
  createdAt: SqliteTimestamp;
  respondedAt: SqliteTimestampSinCoercion | null;
}

export interface ContractTable {
  id: GeneratedId;
  unitId: string;
  investorId: string;
  totalMinorUnits: number;
  currency: string;
  signedAt: SqliteTimestampSinCoercion | null;
  createdAt: SqliteTimestamp;
}

/** El PDF firmado del contrato (SPEC-902 G3-3b). El vigente es el que no tiene `replacedAt`. */
export interface ContractDocumentTable {
  id: GeneratedId;
  contractId: string;
  uploadedById: string;
  storagePath: string;
  sha256Hash: string;
  sizeBytes: number;
  uploadedAt: SqliteTimestamp;
  replacedAt: SqliteTimestampSinCoercion | null;
  confirmedAt: SqliteTimestamp | null;
}

export interface PaymentAttestationTable {
  id: GeneratedId;
  contractId: string;
  stageNumber: number;
  amountMinorUnits: number;
  releasedById: string | null;
  releasedAt: SqliteTimestampSinCoercion;
}

export interface DossierTable {
  id: GeneratedId;
  unitId: string;
  masterHash: string;
  compiledAt: SqliteTimestampSinCoercion;
  shareToken: string | null;
  status: string;
  signedById: string | null;
  signedAt: SqliteTimestampSinCoercion | null;
  rejectionNote: string | null;
}

/** El notario revisó una sección del dossier (SPEC-902 GM-1). */
export interface DossierSectionReviewTable {
  id: GeneratedId;
  dossierId: string;
  section: string;
  masterHash: string;
  contractSha256: string | null;
  reviewedById: string;
  reviewedAt: SqliteTimestampSinCoercion;
}

export interface NotificationTable {
  id: GeneratedId;
  userId: string;
  category: string;
  titleKey: string;
  paramsJson: string | null;
  unitId: string | null;
  readAt: SqliteTimestampSinCoercion | null;
  createdAt: SqliteTimestamp;
}

export interface DisputeTable {
  id: GeneratedId;
  stageId: string;
  projectId: string;
  openedById: string;
  reason: string;
  status: DisputeStatus;
  outcome: DisputeOutcome | null;
  resolution: string | null;
  resolvedById: string | null;
  createdAt: SqliteTimestamp;
  resolvedAt: SqliteTimestampSinCoercion | null;
}

export interface NpsSurveyTable {
  id: GeneratedId;
  investorId: string;
  projectId: string;
  triggerEventType: NpsTriggerEvent;
  token: string;
  score: number | null;
  comment: string | null;
  sentAt: SqliteTimestampSinCoercion;
  respondedAt: SqliteTimestampSinCoercion | null;
}

export interface IdempotencyKeyTable {
  id: string;
  userId: string;
  key: string;
  ruta: string;
  huella: string;
  statusCode: number | null;
  respuesta: string | null;
  createdAt: SqliteTimestamp;
}

export interface Database {
  User: UserTable;
  Session: SessionTable;
  Account: AccountTable;
  Verification: VerificationTable;
  ApiKey: ApiKeyTable;
  Organization: OrganizationTable;
  Project: ProjectTable;
  ProjectCover: ProjectCoverTable;
  ProjectMember: ProjectMemberTable;
  Stage: StageTable;
  StagePolicy: StagePolicyTable;
  Evidence: EvidenceTable;
  AuditLog: AuditLogTable;
  OnChainEvent: OnChainEventTable;
  SimulatedLedgerUtxo: SimulatedLedgerUtxoTable;
  SimulatedLedgerBlock: SimulatedLedgerBlockTable;
  Favorite: FavoriteTable;
  Unit: UnitTable;
  Invitation: InvitationTable;
  CertifierInvitation: CertifierInvitationTable;
  Contract: ContractTable;
  ContractDocument: ContractDocumentTable;
  PaymentAttestation: PaymentAttestationTable;
  Wallet: WalletTable;
  WalletChallenge: WalletChallengeTable;
  Dossier: DossierTable;
  DossierSectionReview: DossierSectionReviewTable;
  Notification: NotificationTable;
  Dispute: DisputeTable;
  NpsSurvey: NpsSurveyTable;
  IdempotencyKey: IdempotencyKeyTable;
  Passkey: PasskeyTable;
  PasskeyChallenge: PasskeyChallengeTable;
  EvidenceSignature: EvidenceSignatureTable;
  EvidenceBundle: EvidenceBundleTable;
  EvidenceBundleItem: EvidenceBundleItemTable;
}

export type ProjectRow = Selectable<ProjectTable>;
export type StageRow = Selectable<StageTable>;
export type OnChainEventRow = Selectable<OnChainEventTable>;
