import { Effect, Schema, SchemaTransformation } from "effect";
import { Multipart } from "effect/http";
import { byteLength, PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARS, userRoleSchema } from "../auth";
import { TOTAL_WEIGHT_BPS } from "../avance";
import { FECHA_O_INSTANTE, INSTANTE, UNIDADES_DECLARADAS } from "../descripciones";
import { DISPUTE_OUTCOMES, DISPUTE_STATUSES } from "../disputes";
import { EVIDENCE_TYPES } from "../documents";
import { DOSSIER_SECTIONS, DOSSIER_STATUSES, EVIDENCE_SIGNER_ROLES } from "../dossier";
import { EVIDENCE_MAX_FILES, EVIDENCE_REJECTION_CODES } from "../evidence-rules";
import { MAX_FIRMANTES } from "../firmantes";
import type { NotificationId, UnitId } from "../ids";
import { INVITATION_STATUSES } from "../invitation";
import { NOTIFICATION_CATEGORIES } from "../notifications";
import { MEMBERSHIP_ROLES, PROJECT_STATUSES } from "../project";
import {
  DEFAULT_STAGE_CATALOG,
  ONCHAIN_EVENT_STATUSES,
  ONCHAIN_EVENT_TYPES,
  STAGE_STATES,
  STAGE_TRANSITION_ERRORS
} from "../stage";
import { UNIT_STATUSES } from "../unit";

// Los mismos patrones y mensajes que `params.ts` y `hashes.ts`: un id, un hash o un TXID que oRPC
// rechaza, el HttpApi también. La `u` no cambia qué aceptan: sin ella, `isPattern` no lleva el
// `pattern` al OpenAPI.
export const Cuid = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9]{23}$/u, { message: "No tiene forma de id válido" })
);
export const Sha256Hex = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{64}$/u, {
    message: "No es un SHA-256 en hex minúscula de 64 caracteres"
  })
);
export const Txid = Schema.String.check(
  Schema.isPattern(/^[0-9a-fA-F]{64}$/u, { message: "No es un TXID: hex de 64 caracteres" })
);

export const OutputRef = Schema.String.check(
  Schema.isPattern(/^[0-9a-fA-F]{64}#\d+$/u, { message: "No es un outputRef: <txid>#<índice>" })
);

/** Una fecha viaja como string ISO en UTC (`date-time` en el OpenAPI, como en oRPC); adentro, `Date`. */
export const Fecha = Schema.String.annotate({ format: "date-time" }).pipe(
  Schema.decodeTo(Schema.Date, SchemaTransformation.dateFromString)
);

export const DossierArtifact = Schema.Struct({
  kind: Schema.Literals(["stage", "evidence", "release"]),
  referenceId: Schema.String,
  label: Schema.String,
  sha256: Schema.NullOr(Sha256Hex),
  txid: Schema.NullOr(Txid),
  uploadSignature: Schema.NullOr(
    Schema.Struct({ role: Schema.Literals(EVIDENCE_SIGNER_ROLES), signedAt: Fecha })
  )
});

export const Dossier = Schema.Struct({
  id: Schema.String,
  unitId: Schema.String,
  unitReference: Schema.String,
  projectId: Schema.String,
  projectName: Schema.String,
  masterHash: Sha256Hex,
  compiledAt: Fecha,
  status: Schema.Literals(DOSSIER_STATUSES),
  artifacts: Schema.Array(DossierArtifact),
  completeness: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  signatureTxid: Schema.NullOr(Txid),
  signedAt: Schema.NullOr(Fecha),
  rejectionNote: Schema.NullOr(Schema.String)
});

const KpiPendiente = Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)));

/** El token del link público: hex de 64, como `hex64ParamSchema`. */
export const TokenDelLink = Schema.String.check(
  Schema.isPattern(/^[a-f0-9]{64}$/u, { message: "No es un hex de 64 caracteres" })
);

/** Lo que ve quien abre el link: el dossier sin ids ni la nota de rechazo (`publicDossierSchema`). */
export const DossierPublico = Schema.Struct({
  unitReference: Dossier.fields.unitReference,
  projectName: Dossier.fields.projectName,
  masterHash: Dossier.fields.masterHash,
  compiledAt: Dossier.fields.compiledAt,
  status: Dossier.fields.status,
  completeness: Dossier.fields.completeness,
  signatureTxid: Dossier.fields.signatureTxid,
  signedAt: Dossier.fields.signedAt,
  artifacts: Dossier.fields.artifacts
});

export const NotaryKpis = Schema.Struct({
  pendingDossiers: KpiPendiente,
  verified: KpiPendiente,
  signed: KpiPendiente,
  unitsUnderReview: KpiPendiente
});

export const PendingDossier = Schema.Struct({
  dossierId: Schema.String,
  unitLabel: Schema.String,
  investorName: Schema.String,
  completeness: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }))
});

export const NotarySignature = Schema.Struct({
  dossierId: Schema.String,
  unitReference: Schema.String,
  projectName: Schema.String,
  masterHash: Sha256Hex,
  signatureTxid: Schema.NullOr(Txid),
  signedAt: Schema.NullOr(Fecha),
  status: Schema.Literals(DOSSIER_STATUSES)
});

/** El query de un listado por cursor, como `cursorPaginationSchema`: `limit` entre 1 y 100, 20 si falta. */
export const PorCursor = {
  cursor: Schema.optionalKey(Schema.String),
  limit: Schema.FiniteFromString.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: 100 })
  )
    .annotate({ default: 20 })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed("20")))
};

type Parametro = { readonly name: string; readonly in: string; readonly schema?: unknown };

/**
 * Un query viaja en strings, y el OpenAPI de HttpApi describe ese lado: `limit` saldría `string`. Esto
 * lo reescribe con lo que significa, el lado del tipo (`integer`, 1 a 100, 20 por defecto), como lo
 * declaraba oRPC: el catálogo del MCP arma con eso la entrada de la tool. Va en `OpenApi.Transform`.
 */
export const queryConSuTipo =
  (campos: Readonly<Record<string, Schema.Top>>) =>
  (operacion: Record<string, unknown>): Record<string, unknown> => ({
    ...operacion,
    parameters: (operacion.parameters as Parametro[]).map((p) => {
      const campo = p.in === "query" ? campos[p.name] : undefined;
      return campo ? { ...p, schema: Schema.toJsonSchemaDocument(Schema.toType(campo)).schema } : p;
    })
  });

/** Una página de un listado por cursor, como `paginatedResponseSchema`. */
export const Pagina = <S extends Schema.Top>(item: S) =>
  Schema.Struct({ items: Schema.Array(item), nextCursor: Schema.NullOr(Schema.String) });

export const PaginaDeFirmas = Pagina(NotarySignature);

const EstadoDeEtapa = Schema.NullOr(Schema.Literals(STAGE_STATES));

/** Un evento on-chain, como `onChainEventSchema`. */
export const OnChainEvent = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  stageId: Schema.NullOr(Schema.String),
  evidenceId: Schema.NullOr(Schema.String),
  referenceId: Schema.NullOr(Schema.String),
  eventIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  eventType: Schema.Literals(ONCHAIN_EVENT_TYPES),
  fromState: EstadoDeEtapa,
  toState: EstadoDeEtapa,
  commitment: Schema.NullOr(Sha256Hex),
  status: Schema.Literals(ONCHAIN_EVENT_STATUSES),
  txid: Schema.NullOr(Txid),
  network: Schema.NullOr(Schema.String),
  outputRef: Schema.NullOr(OutputRef),
  blockTimestamp: Schema.NullOr(Fecha),
  createdAt: Fecha,
  updatedAt: Fecha
});

/** Lo que el notary firma: el `masterHash` que vio (H9). */
export const FirmarDossier = Schema.Struct({ masterHash: Sha256Hex });

export const RechazarDossier = Schema.Struct({
  note: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  masterHash: Sha256Hex
});

export const FirmaDelDossier = Schema.Struct({
  dossierId: Schema.String,
  masterHash: Sha256Hex,
  signedAt: Schema.optionalKey(Fecha),
  anchor: Schema.optionalKey(OnChainEvent)
});

export const RechazoDelDossier = Schema.Struct({
  dossierId: Schema.String,
  status: Schema.Literal("rejected")
});

export const DossierCompartido = Schema.Struct({
  shareToken: Schema.String,
  path: Schema.String,
  masterHash: Sha256Hex
});

/** Los cinco roles, en el orden de `userRoleSchema`. */
export const ROLES = userRoleSchema.options;
export const Rol = Schema.Literals(ROLES);

/** El perfil de quien pide, como `profileSchema`. */
export const Perfil = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  role: Rol,
  fullName: Schema.String,
  isActive: Schema.Boolean,
  notificationPrefsJson: Schema.NullOr(Schema.String),
  createdAt: Fecha,
  updatedAt: Fecha
});

export const ActualizarPerfil = Schema.Struct({
  fullName: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120))
});

const CANALES = ["stage", "document", "release", "signature", "certificate"] as const;

/** Las cinco preferencias, completas: lo que falta guardado es `true`. */
export const Preferencias = Schema.Struct(
  Object.fromEntries(CANALES.map((c) => [c, Schema.Boolean])) as Record<
    (typeof CANALES)[number],
    typeof Schema.Boolean
  >
);

/** Las que cambian: cualquiera de las cinco, ninguna obligatoria. */
export const ActualizarPreferencias = Schema.Struct(
  Object.fromEntries(CANALES.map((c) => [c, Schema.optionalKey(Schema.Boolean)])) as Record<
    (typeof CANALES)[number],
    Schema.optionalKey<typeof Schema.Boolean>
  >
);

/** Un email, con la regex y el mensaje de `z.email()`. */
export const Email = Schema.String.annotate({ format: "email" }).check(
  Schema.isPattern(
    /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/u,
    { message: "Invalid email address" }
  )
);

/** La política de `passwordSchema`: caracteres por abajo, bytes por arriba (bcrypt corta a los 72). */
export const Password = Schema.String.check(
  Schema.makeFilter(
    (pw: string) =>
      [...pw].length >= PASSWORD_MIN_CHARS ||
      `La contraseña necesita al menos ${PASSWORD_MIN_CHARS} caracteres`
  ),
  Schema.makeFilter(
    (pw: string) =>
      byteLength(pw) <= PASSWORD_MAX_BYTES ||
      `La contraseña no puede superar los ${PASSWORD_MAX_BYTES} bytes`
  )
);

/** Un usuario en el listado del admin, como `userSummarySchema`. */
export const UsuarioResumen = Schema.Struct({
  id: Schema.String,
  email: Email,
  role: Rol,
  fullName: Schema.String,
  isActive: Schema.Boolean,
  createdAt: Fecha
});

/** Lo que devuelve un alta o un cambio, como `userMutationResultSchema`. */
export const UsuarioCambiado = Schema.Struct({
  id: Schema.String,
  email: Email,
  role: Rol,
  fullName: Schema.String,
  isActive: Schema.Boolean
});

const NombreCompleto = Schema.String.check(Schema.isMinLength(1));

export const CrearUsuario = Schema.Struct({
  email: Email,
  password: Password,
  role: Rol,
  fullName: NombreCompleto
});

export const ActualizarUsuario = Schema.Struct({
  fullName: Schema.optionalKey(NombreCompleto),
  role: Schema.optionalKey(Rol),
  isActive: Schema.optionalKey(Schema.Boolean),
  password: Schema.optionalKey(Password)
});

/** Lo que pide el login, como `loginRequestSchema`: la política de passwords no se le aplica. */
export const Ingreso = Schema.Struct({
  email: Email,
  password: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024))
});

/** El usuario de la sesión, como `sessionUserSchema`. */
export const UsuarioDeLaSesion = Schema.Struct({
  id: Schema.String,
  email: Email,
  role: Rol,
  fullName: Schema.String
});

/** El token y su usuario, como `loginResponseSchema`. */
export const SesionIniciada = Schema.Struct({
  token: Schema.String.check(Schema.isMinLength(1)),
  user: UsuarioDeLaSesion
});

/** Quién pide, como `meResponseSchema`. */
export const Yo = Schema.Struct({
  ...UsuarioDeLaSesion.fields,
  isActive: Schema.Boolean,
  createdAt: Fecha
});

/** Una passkey, sin su clave pública: lo que la web necesita para pedir la firma (D-112). */
export const Passkey = Schema.Struct({
  id: Schema.String,
  credentialId: Schema.String,
  transports: Schema.Array(Schema.String),
  createdAt: Fecha,
  lastUsedAt: Schema.NullOr(Fecha)
});

/** Las opciones de WebAuthn para crear una passkey: el navegador las lee tal cual. */
export const OpcionesDeRegistro = Schema.Record(Schema.String, Schema.Unknown);

/** Lo que devuelve el navegador al crear la passkey (`RegistrationResponseJSON`). */
export const RespuestaDeRegistro = Schema.Struct({
  id: Schema.String,
  rawId: Schema.String,
  type: Schema.Literal("public-key"),
  response: Schema.Record(Schema.String, Schema.Unknown),
  clientExtensionResults: Schema.Record(Schema.String, Schema.Unknown),
  authenticatorAttachment: Schema.optionalKey(Schema.String)
});

/** La wallet vigente de una persona. La clave no viaja: a la persona le dice algo su dirección. */
export const Wallet = Schema.Struct({
  id: Schema.String,
  address: Schema.String,
  createdAt: Fecha
});

/** `enabled` en `false`: acá todavía no se firma con wallets propias (D-113). */
export const WalletPropia = Schema.Struct({
  enabled: Schema.Boolean,
  wallet: Schema.NullOr(Wallet)
});

export const MensajeParaLaWallet = Schema.Struct({ message: Schema.String });

const HexCorto = Schema.String.check(
  Schema.isPattern(/^([0-9a-f]{2}){1,1024}$/u, { message: "No es hex" })
);

/** Lo que devuelve `signData` del navegador (CIP-30), con el mensaje y la dirección que firmó. */
export const VincularWallet = Schema.Struct({
  message: Schema.String.check(Schema.isMaxLength(200)),
  address: HexCorto,
  signature: HexCorto,
  key: HexCorto
});

/** Un puntaje entero de 0 a 10 y un comentario opcional, sin los espacios de las puntas (SPEC-503). */
export const ResponderEncuesta = Schema.Struct({
  score: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10 })),
  comment: Schema.optionalKey(
    Schema.String.pipe(
      Schema.decodeTo(Schema.String.check(Schema.isMaxLength(1000)), SchemaTransformation.trim())
    )
  )
});

export const EncuestaRespondida = Schema.Struct({ respondedAt: Fecha });

const Cantidad = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** El NPS agregado: ni los comentarios ni quién respondió qué. */
export const ResumenNps = Schema.Struct({
  promoters: Cantidad,
  passives: Cantidad,
  detractors: Cantidad,
  responseCount: Cantidad,
  sentCount: Cantidad,
  /** `% promotores − % detractores`; `null` sin respuestas, que no es lo mismo que 0. */
  score: Schema.NullOr(Schema.Finite.check(Schema.isBetween({ minimum: -100, maximum: 100 }))),
  minimumResponses: Cantidad,
  belowMinimum: Schema.Boolean
});

/** Una proporción de 0 a 1, o `null` cuando no hay denominador: sin datos no es 0. */
const Tasa = Schema.NullOr(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })));

/** `?projectIds=a,b`: ids separados por coma, sin espacios. */
export const ListaDeIds = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9]{23}(,[a-z][a-z0-9]{23})*$/u, {
    message: "No es una lista de ids"
  })
);

/** De los stages críticos de cada unidad vendida (D-028), cuántos están `Completed` (SPEC-504). */
export const CompletitudDocumental = Schema.Struct({
  perUnit: Schema.Array(
    Schema.Struct({
      unitId: Schema.String,
      completedRequired: Cantidad,
      totalRequired: Cantidad,
      rate: Tasa
    })
  ),
  /** Promedio simple de `rate` entre las unidades vendidas que tienen stages críticos. */
  overallRate: Tasa
});

/** Lo declarado, por moneda: sumar entre monedas sin una tasa sería un número inventado. */
export const ValorDeclarado = Schema.Struct({
  currency: Schema.String,
  totalMinorUnits: Cantidad
});

/** Los ocho números del criterio 1 de M4 (SPEC-501). */
export const MetricasDelPiloto = Schema.Struct({
  signedContractsCount: Cantidad,
  evidenceBundlesCount: Cantidad,
  releasesCount: Cantidad,
  /**
   * Siempre `null` hoy: toda transacción la firma la wallet de servicio (D-078) y `OnChainEvent` no
   * guarda quién firmó. Contar cuentas no es contar wallets.
   */
  uniqueWalletsCount: Schema.Null,
  declaredValueByCurrency: Schema.Array(ValorDeclarado),
  documentCompletenessRate: Tasa,
  disputesCount: Cantidad,
  /** Disputas sobre liberaciones (D-104): puede pasar de 1. */
  disputeRate: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  nps: ResumenNps
});

export const InformeDelPiloto = Schema.Struct({
  total: MetricasDelPiloto,
  perProject: Schema.Array(
    Schema.Struct({
      ...MetricasDelPiloto.fields,
      projectId: Schema.String,
      projectName: Schema.String
    })
  )
});

/** Un id con la marca de `ids.ts`: solo de tipo, en el cable y en el OpenAPI es un string. */
const idConMarca = <Id extends string>() => Schema.String as unknown as Schema.Codec<Id, string>;

/** Un aviso: la clave de traducción y sus parámetros, nunca la frase armada (regla 15). */
export const Notificacion = Schema.Struct({
  id: idConMarca<NotificationId>(),
  category: Schema.Literals(NOTIFICATION_CATEGORIES),
  titleKey: Schema.String,
  params: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite])),
  unitId: Schema.NullOr(idConMarca<UnitId>()),
  readAt: Schema.NullOr(Fecha),
  createdAt: Fecha
});

export const FiltroDeNotificaciones = Schema.Struct({
  unitId: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
  category: Schema.optionalKey(Schema.Literals(NOTIFICATION_CATEGORIES))
});

export const NoLeidas = Schema.Struct({ unread: Cantidad });

/** Una fila del registro, sin el nombre ni el rol de quien actuó. */
export const FilaDelAudit = Schema.Struct({
  id: Schema.String,
  actorUserId: Schema.NullOr(Schema.String),
  action: Schema.String,
  entityType: Schema.String,
  entityId: Schema.String,
  metadataJson: Schema.NullOr(Schema.String),
  createdAt: Fecha
});

/** Cuánto tarda en llegar a la cadena una aceptación; `null` sin muestras confirmadas. */
export const DeLaReservaAlEscrow = Schema.Struct({
  sampleSize: Cantidad,
  medianMinutes: Schema.NullOr(Schema.Finite),
  maxMinutes: Schema.NullOr(Schema.Finite),
  withBlockTimestampCount: Cantidad
});

/** Texto obligatorio de hasta 2000 caracteres, medido sin los espacios de las puntas. */
const TextoLibre = Schema.String.pipe(
  Schema.decodeTo(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
    SchemaTransformation.trim()
  )
);

export const AbrirDisputa = Schema.Struct({ stageId: Cuid, reason: TextoLibre });

export const ResolverDisputa = Schema.Struct({
  resolution: TextoLibre,
  outcome: Schema.Literals(DISPUTE_OUTCOMES)
});

export const FiltroDeDisputas = Schema.Struct({
  projectId: Cuid,
  status: Schema.optionalKey(Schema.Literals(DISPUTE_STATUSES))
});

export const Disputa = Schema.Struct({
  id: Schema.String,
  stageId: Schema.String,
  projectId: Schema.String,
  openedById: Schema.String,
  reason: Schema.String,
  status: Schema.Literals(DISPUTE_STATUSES),
  outcome: Schema.NullOr(Schema.Literals(DISPUTE_OUTCOMES)),
  resolution: Schema.NullOr(Schema.String),
  resolvedById: Schema.NullOr(Schema.String),
  createdAt: Fecha,
  resolvedAt: Schema.NullOr(Fecha)
});

const Natural = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** Un hex de 64 en un path, como `hex64ParamSchema`. */
export const Hex64 = TokenDelLink;

/** Un proyecto, como `projectSchema`: el estado sale de sus etapas (D-110). */
export const Proyecto = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  slug: Schema.String,
  address: Schema.NullOr(Schema.String),
  city: Schema.NullOr(Schema.String),
  country: Schema.NullOr(Schema.String),
  latitude: Schema.NullOr(Schema.Finite),
  longitude: Schema.NullOr(Schema.Finite),
  totalUnits: Natural,
  estimatedDelivery: Schema.NullOr(Fecha),
  status: Schema.Literals(PROJECT_STATUSES),
  organizationId: Schema.NullOr(Schema.String),
  coverUpdatedAt: Schema.NullOr(Fecha),
  createdAt: Fecha,
  updatedAt: Fecha
});

/** Una etapa, como `stageSchema`. */
export const Etapa = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  name: Schema.String,
  sequenceOrder: Schema.Int.check(Schema.isGreaterThan(0)),
  state: Schema.Literals(STAGE_STATES),
  validationCritical: Schema.Boolean,
  weightBps: Natural,
  certifiedAt: Schema.NullOr(Fecha),
  certifiedById: Schema.NullOr(Schema.String),
  createdAt: Fecha,
  updatedAt: Fecha
});

/** Una evidencia, como `evidenceSchema`: sin dónde está guardada (D-011). */
export const Evidencia = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  stageId: Schema.NullOr(Schema.String),
  uploadedById: Schema.String,
  evidenceType: Schema.Literals(EVIDENCE_TYPES),
  category: Schema.String,
  authoritative: Schema.Boolean,
  originalFilename: Schema.String,
  storedFilename: Schema.String,
  mimeType: Schema.String,
  sizeBytes: Natural,
  sha256Hash: Sha256Hex,
  uploadedAt: Fecha,
  createdAt: Fecha,
  updatedAt: Fecha
});

export const EvidenciaConDetalle = Schema.Struct({
  ...Evidencia.fields,
  project: Proyecto,
  stage: Schema.NullOr(Etapa),
  uploadedBy: Schema.Struct({ id: Schema.String, email: Email, fullName: Schema.String })
});

export const ActualizarEvidencia = Schema.Struct({
  category: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
  authoritative: Schema.optionalKey(Schema.Boolean),
  issuingAuthority: Schema.optionalKey(Schema.NullOr(Schema.String.check(Schema.isMaxLength(200)))),
  evidenceType: Schema.optionalKey(Schema.Literals(EVIDENCE_TYPES)),
  stageId: Schema.optionalKey(Schema.NullOr(Schema.String))
});

const Base64Url = Schema.String.check(Schema.isPattern(/^[\w-]+$/u));

/**
 * La firma de quien subió la evidencia, con lo que hace falta para verificarla sin la API: el challenge
 * es el SHA-256 de `mensajeDelLote(stageId, fileHashes)` (D-112, SPEC-902). `publicKey` es la clave COSE
 * de la passkey.
 */
export const FirmaDeLaEvidencia = Schema.Struct({
  stageId: Schema.String,
  fileHashes: Schema.Array(Sha256Hex).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(EVIDENCE_MAX_FILES)
  ),
  publicKey: Base64Url,
  authenticatorData: Base64Url,
  clientDataJSON: Base64Url,
  signature: Base64Url,
  signedAt: Schema.String.annotate({ format: "date-time" })
});

/** El camino de un archivo a la raíz anclada. Sin confirmar, no hay TXID ni hora que mostrar. */
export const PruebaDeEvidencia = Schema.Struct({
  merkleRoot: Sha256Hex,
  leaf: Sha256Hex,
  proof: Schema.Array(
    Schema.Struct({ sibling: Sha256Hex, position: Schema.Literals(["left", "right"]) })
  ),
  signerUserId: Schema.String,
  signature: Schema.NullOr(FirmaDeLaEvidencia),
  anchorStatus: Schema.NullOr(Schema.Literals(ONCHAIN_EVENT_STATUSES)),
  txid: Schema.NullOr(Txid),
  timestamp: Schema.NullOr(Fecha)
});

export const ArchivosDelPaquete = Schema.Struct({
  bundleId: Schema.String,
  merkleRoot: Sha256Hex,
  files: Schema.Array(
    Schema.Struct({
      evidenceId: Schema.String,
      sha256Hash: Sha256Hex,
      filename: Schema.NullOr(Schema.String)
    })
  )
});

/** Lo que hizo un barrido de la cadena, y los hilos que siguen sospechosos. */
export const Reconciliacion = Schema.Struct({
  revisados: Natural,
  confirmados: Natural,
  sospechosos: Schema.Array(
    Schema.Struct({
      eventId: Schema.String,
      projectId: Schema.String,
      stageId: Schema.NullOr(Schema.String),
      eventIndex: Natural,
      fromState: EstadoDeEtapa,
      toState: EstadoDeEtapa,
      status: Schema.Literals(ONCHAIN_EVENT_STATUSES),
      createdAt: Fecha
    })
  ),
  reparados: Schema.Array(
    Schema.Struct({ eventId: Schema.String, txid: Txid, outputRef: OutputRef })
  ),
  /** Los anclajes por commitment `Failed` o vencidos que se volvieron a anclar (H10). */
  reanclados: Schema.Array(Schema.Struct({ eventId: Schema.String, txid: Txid })),
  /** Las etapas con evidencia firmada que seguían `Pending` y arrancaron (SPEC-902 G0-3). */
  retomadas: Schema.Array(Schema.Struct({ stageId: Schema.String, txid: Schema.NullOr(Txid) })),
  /** Los avisos de plazo por vencer o vencido que salieron en esta corrida. */
  avisosDePlazo: Natural
});

const VERDADERO = ["true", "on", "1"];
const FALSO = ["false", "off", "0", ""];

/** Un booleano de un formulario: `on` es el de un checkbox. */
const BooleanoDeFormulario = Schema.String.check(
  Schema.makeFilter(
    (v) => [...VERDADERO, ...FALSO].includes(v.toLowerCase()) || "Valor booleano no reconocido"
  )
).pipe(
  Schema.decodeTo(
    Schema.Boolean,
    SchemaTransformation.transform({
      decode: (v) => VERDADERO.includes(v.toLowerCase()),
      encode: String
    })
  )
);

/** Los campos de texto de la subida de evidencia. */
export const CamposDeLaSubida = Schema.Struct({
  evidenceType: Schema.Literals(EVIDENCE_TYPES),
  category: Schema.String.check(Schema.isMinLength(1)),
  description: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(2000))),
  authoritative: Schema.optionalKey(BooleanoDeFormulario),
  issuingAuthority: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
  // Opcional para que su falta sea `EVIDENCE_UNSIGNED` y no un 400 genérico (D-112).
  signature: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(16_384)).annotate({
      description:
        "The WebAuthn assertion (AuthenticationResponseJSON, as JSON) of the uploader's passkey over SHA-256 of `propnexus/evidencia/v1`, the stage id and each file's SHA-256, one per line, in upload order"
    })
  )
});

export const SubirEvidencia = Schema.Struct({
  file: Multipart.FilesSchema.check(Schema.isMinLength(1), Schema.isMaxLength(EVIDENCE_MAX_FILES)),
  ...CamposDeLaSubida.fields
});

/** El archivo que no entró: su posición en lo que se mandó, y por qué. */
export const ArchivoRechazado = Schema.Struct({
  index: Natural,
  code: Schema.Literals(EVIDENCE_REJECTION_CODES)
});

/** Por qué una etapa con evidencia nueva sigue `Pending`: la reconciliación la retoma (SPEC-902 G0-3). */
export const MotivoSinArrancar = Schema.Literals([
  STAGE_TRANSITION_ERRORS.deadlineNotReached,
  STAGE_TRANSITION_ERRORS.threadBehind
]);

export const EvidenciaSubida = Schema.Struct({
  evidences: Schema.Array(Evidencia).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(EVIDENCE_MAX_FILES)
  ),
  rejected: Schema.Array(ArchivoRechazado).check(Schema.isMaxLength(EVIDENCE_MAX_FILES)),
  bundleId: Schema.String,
  merkleRoot: Sha256Hex,
  anchor: OnChainEvent,
  stageStartBlocked: Schema.NullOr(MotivoSinArrancar)
});

/** Una etapa con su evidencia y su proyecto; sin hilo, todavía no se puede anclar una transición. */
export const EtapaConDetalle = Schema.Struct({
  ...Etapa.fields,
  evidences: Schema.Array(Evidencia),
  project: Proyecto,
  hasOnChainThread: Schema.Boolean
});

/** Sin `state`: el estado lo mueve solo una transición. */
export const ActualizarEtapa = Schema.Struct({
  name: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
  sequenceOrder: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  validationCritical: Schema.optionalKey(Schema.Boolean)
});

export const TransicionDeEtapa = Schema.Struct({ state: Schema.Literals(STAGE_STATES) });

/** La etapa después de una transición, con el evento que la ancla. */
export const EtapaAnclada = Schema.Struct({ ...Etapa.fields, anchor: OnChainEvent });

const Firmantes = Schema.Struct({
  keys: Schema.Array(Schema.String.check(Schema.isPattern(/^[0-9a-f]{56}$/u))).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(MAX_FIRMANTES)
  ),
  threshold: Schema.Int.check(Schema.isGreaterThan(0))
});

/** La política de una etapa: un conjunto en `null` es el operador, y un plazo en `null`, ninguno. */
export const PoliticaDeLaEtapa = Schema.Struct({
  start: Schema.NullOr(Firmantes),
  review: Schema.NullOr(Firmantes),
  fallback: Schema.NullOr(Firmantes),
  deadline: Schema.NullOr(Fecha)
});

export const KpisDelCertifier = Schema.Struct({
  assigned: Natural,
  certified: Natural,
  observed: Natural,
  totalStages: Natural
});

export const AsignacionDelCertifier = Schema.Struct({
  stageId: Schema.String,
  projectName: Schema.String,
  stageName: Schema.String,
  sequenceOrder: Schema.Int.check(Schema.isGreaterThan(0))
});

/** La etapa como la revisa el certifier: su evidencia, el paquete anclado y qué se decidió antes. */
export const EtapaDelCertifier = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  sequenceOrder: Schema.Int.check(Schema.isGreaterThan(0)),
  state: Schema.Literals(STAGE_STATES),
  validationCritical: Schema.Boolean,
  weightBps: Natural,
  /** `null`: su hilo es v1, sin firmantes ni plazo propios. */
  policy: Schema.NullOr(PoliticaDeLaEtapa),
  projectId: Schema.String,
  projectName: Schema.String,
  evidence: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      originalFilename: Schema.String,
      category: Schema.String,
      authoritative: Schema.Boolean,
      mimeType: Schema.String,
      sha256Hash: Schema.NullOr(Sha256Hex),
      uploadedAt: Fecha,
      txid: Schema.NullOr(Txid)
    })
  ),
  bundle: Schema.NullOr(Schema.Struct({ id: Schema.String, txid: Schema.NullOr(Txid) })),
  history: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      toState: Schema.Literals(STAGE_STATES),
      createdAt: Fecha,
      note: Schema.NullOr(Schema.String),
      txid: Schema.NullOr(Txid)
    })
  )
});

export const ObservarEtapa = Schema.Struct({
  note: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000))
});

/** Lo que certificó quien pide. Sin TXID está pendiente, nunca "verificado" (regla 17). */
export const PaginaDeCertificados = Pagina(
  Schema.Struct({
    stageId: Schema.String,
    stageName: Schema.String,
    projectName: Schema.String,
    certifiedAt: Schema.NullOr(Fecha),
    commitmentHash: Schema.NullOr(Sha256Hex),
    txid: Schema.NullOr(Txid),
    anchorStatus: Schema.NullOr(Schema.Literals(ONCHAIN_EVENT_STATUSES))
  })
);

/** La invitación a certificar un proyecto. */
export const InvitacionACertificar = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  projectName: Schema.String,
  certifierId: Schema.String,
  certifierName: Schema.String,
  status: Schema.Literals(INVITATION_STATUSES),
  createdAt: Fecha,
  respondedAt: Schema.NullOr(Fecha)
});

/** Un instante que manda el cliente: ISO en UTC, con segundos, y de un día que existe. */
export const Instante = Schema.String.annotate({
  format: "date-time",
  description: INSTANTE
}).check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/u, {
    message: "Invalid ISO datetime"
  }),
  Schema.makeFilter(
    (v: string) =>
      (!Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v.slice(0, 10)) ||
      "Invalid ISO datetime"
  )
);

export const Latitud = Schema.Finite.check(Schema.isBetween({ minimum: -90, maximum: 90 }));
export const Longitud = Schema.Finite.check(Schema.isBetween({ minimum: -180, maximum: 180 }));

const NoVacio = Schema.String.check(Schema.isMinLength(1));

export const FiltroDeProyectos = Schema.Struct({
  status: Schema.optionalKey(Schema.Literals(PROJECT_STATUSES)),
  city: Schema.optionalKey(NoVacio),
  q: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  sort: Schema.optionalKey(Schema.Literals(["recent", "name", "delivery"])),
  /** `minLon,minLat,maxLon,maxLat`. */
  bbox: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/u))
  )
});

/** Sin `status`: sale de las etapas (D-110). */
export const CrearProyecto = Schema.Struct({
  name: NoVacio,
  slug: NoVacio,
  address: Schema.optionalKey(Schema.String),
  city: Schema.optionalKey(Schema.String),
  country: Schema.optionalKey(Schema.String),
  latitude: Latitud,
  longitude: Longitud,
  totalUnits: Natural.annotate({ default: 0 }).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(0))
  ),
  estimatedDelivery: Schema.optionalKey(Instante)
});

export const ActualizarProyecto = Schema.Struct({
  name: Schema.optionalKey(NoVacio),
  slug: Schema.optionalKey(NoVacio),
  address: Schema.optionalKey(Schema.String),
  city: Schema.optionalKey(Schema.String),
  country: Schema.optionalKey(Schema.String),
  latitude: Schema.optionalKey(Latitud),
  longitude: Schema.optionalKey(Longitud),
  totalUnits: Schema.optionalKey(Natural),
  estimatedDelivery: Schema.optionalKey(Instante)
});

export const AgregarMiembro = Schema.Struct({
  userId: NoVacio,
  membershipRole: Schema.Literals(MEMBERSHIP_ROLES)
});

export const Miembro = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  projectId: Schema.String,
  membershipRole: Schema.Literals(MEMBERSHIP_ROLES),
  createdAt: Fecha
});

export const MiembroConUsuario = Schema.Struct({ ...Miembro.fields, user: UsuarioDeLaSesion });

export const ProyectoConEtapas = Schema.Struct({
  ...Proyecto.fields,
  stages: Schema.Array(Etapa)
});

export const ProyectoConDetalle = Schema.Struct({
  ...ProyectoConEtapas.fields,
  members: Schema.Array(MiembroConUsuario)
});

export const InvitarCertifier = Schema.Struct({ certifierId: NoVacio });

/** Un documento del proyecto. Sin TXID, su anclaje es `Pending` (regla 17). */
export const DocumentoDelProyecto = Schema.Struct({
  id: Schema.String,
  stageId: Schema.NullOr(Schema.String),
  evidenceType: Schema.Literals(EVIDENCE_TYPES),
  category: Schema.String,
  authoritative: Schema.Boolean,
  originalFilename: Schema.String,
  mimeType: Schema.String,
  sizeBytes: Natural,
  sha256Hash: Sha256Hex,
  uploadedAt: Fecha,
  txid: Schema.NullOr(Txid),
  anchorStatus: Schema.Literals(ONCHAIN_EVENT_STATUSES)
});

const Piso = Schema.NullOr(Schema.Int);

export const PisoDelEdificio = Schema.Struct({
  floor: Piso,
  units: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      unitReference: Schema.String,
      floor: Piso,
      status: Schema.Literals(UNIT_STATUSES)
    })
  )
});

/** Un proyecto con su avance y desde cuánto se vende; `null` sin una única moneda. */
export const ProyectoConAvance = Schema.Struct({
  ...Proyecto.fields,
  stageCount: Natural,
  progress: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  priceFromMinorUnits: Schema.NullOr(Natural),
  priceCurrency: Schema.NullOr(Schema.String)
});

const Medida = Schema.NullOr(Schema.Int.check(Schema.isGreaterThan(0)));
const ProyectoDelPerfil = Schema.Struct({
  ...ProyectoConAvance.fields,
  sizeMinM2: Medida,
  sizeMaxM2: Medida
});

/** Quién construye: sus proyectos y lo que hizo, sin puntaje (D-094). */
export const PerfilDelDeveloper = Schema.Struct({
  organization: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    slug: Schema.String,
    bio: Schema.NullOr(Schema.String),
    foundedYear: Schema.NullOr(Schema.Int)
  }),
  stats: Schema.Struct({
    projectsDelivered: Natural,
    unitsSold: Natural,
    investors: Natural,
    yearsInBusiness: Schema.NullOr(Natural)
  }),
  previousProjects: Schema.Array(ProyectoDelPerfil),
  activeProjects: Schema.Array(ProyectoDelPerfil)
});

export const EtapaConHilo = Schema.Struct({ ...Etapa.fields, hasOnChainThread: Schema.Boolean });

/** La etapa vista desde su proyecto: la política, la evidencia, el último paquete y su historia. */
export const EtapaDelProyecto = Schema.Struct({
  ...EtapaConHilo.fields,
  policy: Schema.NullOr(PoliticaDeLaEtapa),
  evidences: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      evidenceType: Schema.Literals(EVIDENCE_TYPES),
      category: Schema.String,
      authoritative: Schema.Boolean,
      originalFilename: Schema.String,
      mimeType: Schema.String,
      sizeBytes: Natural,
      sha256Hash: Sha256Hex,
      uploadedAt: Fecha,
      photoTakenAt: Schema.NullOr(Schema.String).annotate({
        description:
          "Camera clock time declared by the photo's EXIF, unverified; no zone unless declared"
      }),
      photoLatitudeE6: Schema.NullOr(Schema.Int).annotate({
        description: "Latitude declared by the photo's EXIF, unverified, in millionths of a degree"
      }),
      photoLongitudeE6: Schema.NullOr(Schema.Int).annotate({
        description: "Longitude declared by the photo's EXIF, unverified, in millionths of a degree"
      })
    })
  ),
  bundle: Schema.NullOr(
    Schema.Struct({ id: Schema.String, commitmentHash: Sha256Hex, createdAt: Fecha })
  ),
  events: Schema.Array(
    Schema.Struct({
      eventType: Schema.Literals(ONCHAIN_EVENT_TYPES),
      toState: EstadoDeEtapa,
      commitment: Schema.NullOr(Sha256Hex),
      txid: Schema.NullOr(Txid),
      status: Schema.Literals(ONCHAIN_EVENT_STATUSES),
      outputRef: Schema.NullOr(OutputRef),
      createdAt: Fecha
    })
  )
});

/** Una lista del developer: el proyecto con sus etapas y cuánta evidencia tiene. */
export const ProyectoDelDeveloper = Schema.Struct({
  ...ProyectoConEtapas.fields,
  evidenceCount: Natural
});

/** Un conjunto de firmantes que se puede cumplir: espejo de `signerSetSchema` y de `fsm.ak`. */
const FirmantesPedidos = Firmantes.check(
  Schema.makeFilter(
    ({ keys, threshold }) =>
      threshold <= keys.length || {
        path: ["threshold"],
        issue: "el umbral no puede pasar la cantidad de claves"
      }
  ),
  Schema.makeFilter(
    ({ keys }) =>
      new Set(keys).size === keys.length || {
        path: ["keys"],
        issue: "una clave repetida inflaría el umbral"
      }
  )
);

/**
 * Cómo nace cada etapa del catálogo (D-112): su peso en el avance, su plazo y quién firma. Lo que no
 * se dice queda en el valor por defecto: el peso del catálogo, sin plazo, el operador.
 */
export const ConfiguracionDeEtapa = Schema.Struct({
  start: Schema.optionalKey(FirmantesPedidos),
  review: Schema.optionalKey(FirmantesPedidos),
  fallback: Schema.optionalKey(FirmantesPedidos),
  weightBps: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: TOTAL_WEIGHT_BPS })),
  deadline: Schema.optionalKey(Instante)
});

const FechaSola = Schema.String.annotate({ format: "date" }).check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u, { message: "Invalid ISO date" }),
  Schema.makeFilter(
    (v: string) =>
      (!Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v) ||
      "Invalid ISO date"
  )
);

export const CrearProyectoDelDeveloper = Schema.Struct({
  name: NoVacio,
  slug: NoVacio,
  address: Schema.optionalKey(Schema.String),
  city: Schema.optionalKey(Schema.String),
  country: Schema.optionalKey(Schema.String),
  latitude: Latitud,
  longitude: Longitud,
  totalUnits: Schema.optionalKey(Natural.annotate({ description: UNIDADES_DECLARADAS })),
  estimatedDelivery: Schema.optionalKey(
    Schema.Union([FechaSola, Instante]).annotate({ description: FECHA_O_INSTANTE })
  ),
  stages: Schema.optionalKey(
    Schema.Array(ConfiguracionDeEtapa)
      .annotate({
        description: "Una por etapa del catálogo, en orden: peso, plazo y firmantes (D-112)"
      })
      .check(
        Schema.isMinLength(DEFAULT_STAGE_CATALOG.length),
        Schema.isMaxLength(DEFAULT_STAGE_CATALOG.length),
        Schema.makeFilter(
          (etapas) =>
            etapas.reduce((suma, e) => suma + e.weightBps, 0) === TOTAL_WEIGHT_BPS ||
            "los pesos de las etapas suman 10000 (100 %)"
        )
      )
  )
});

/** El proyecto recién creado: cada etapa con su anclaje, también si salió `Failed` (D-059). */
export const ProyectoCreado = Schema.Struct({
  ...Proyecto.fields,
  stages: Schema.Array(EtapaAnclada)
});

export const AvanceDeLaEtapa = Schema.Struct({
  stageId: Schema.String,
  stageName: Schema.String,
  sequenceOrder: Schema.Int.check(Schema.isGreaterThan(0)),
  state: Schema.Literals(STAGE_STATES),
  weightBps: Natural,
  /** `null`: su hilo es v1, sin firmantes ni plazo propios. */
  policy: Schema.NullOr(PoliticaDeLaEtapa),
  certifiedAt: Schema.NullOr(Fecha),
  projectId: Schema.String,
  projectName: Schema.String,
  estimatedDelivery: Schema.NullOr(Fecha),
  /** Lo que escribió el certifier, mientras la etapa siga `Observed`. */
  observationNote: Schema.NullOr(Schema.String),
  /** Los avisos sin leer de quien pregunta sobre esta etapa. */
  noticeIds: Schema.Array(Schema.String)
});

export const FiltroDeDocumentos = Schema.Struct({
  status: Schema.optionalKey(Schema.Literals(["anchored", "pending"]))
});

export const DocumentoDelDeveloper = Schema.Struct({
  id: Schema.String,
  filename: Schema.String,
  category: Schema.String,
  authoritative: Schema.Boolean,
  sha256Hash: Schema.NullOr(Sha256Hex),
  uploadedAt: Fecha,
  txid: Schema.NullOr(Txid),
  anchorStatus: Schema.NullOr(Schema.Literals(ONCHAIN_EVENT_STATUSES))
});

export const AnclarDocumento = Schema.Struct({ evidenceId: NoVacio });

export const FiltroDelHistorial = Schema.Struct({
  ...PorCursor,
  category: Schema.optionalKey(Schema.String)
});

export const PaginaDelHistorial = Pagina(
  Schema.Struct({
    id: Schema.String,
    action: Schema.String,
    entityType: Schema.String,
    entityId: Schema.String,
    metadataJson: Schema.NullOr(Schema.String),
    createdAt: Fecha,
    actorName: Schema.NullOr(Schema.String),
    actorRole: Schema.NullOr(Rol)
  })
);

export const KpisDelDeveloper = Schema.Struct({
  activeProjects: Natural,
  totalUnits: Schema.NullOr(Natural),
  capitalRaisedMinorUnits: Schema.NullOr(Natural),
  averageProgress: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  verifiedDocuments: Natural
});

/** Una dirección a buscar: los espacios de los bordes no cuentan para el largo. */
export const BuscarDireccion = Schema.Struct({
  // `isMinLength` cuenta unidades UTF-16 y el OpenAPI, caracteres: saldría `minLength: 2`.
  q: Schema.Trim.check(Schema.isMinCodePoints(3), Schema.isMaxLength(200))
});

export const PuntoEncontrado = Schema.Struct({
  match: Schema.NullOr(
    Schema.Struct({ latitude: Latitud, longitude: Longitud, label: Schema.String })
  )
});

export const SubirPortada = Schema.Struct({ file: Multipart.SingleFileSchema });

/** La versión nueva de la portada: la referencia de almacenamiento no sale. */
export const PortadaCargada = Schema.Struct({ coverUpdatedAt: Fecha });

/** El PDF firmado de un contrato: su hash, cuándo se subió, cuándo lo confirmó el comprador y su anclaje. */
export const DocumentoDelContrato = Schema.Struct({
  sha256Hash: Sha256Hex,
  uploadedAt: Fecha,
  confirmedAt: Schema.NullOr(Fecha),
  txid: Schema.NullOr(Txid)
});

/** Lo que el comprador confirma: el hash del archivo que vio. */
export const ConfirmarDocumentoDelContrato = Schema.Struct({ sha256Hash: Sha256Hex });

/** La revisión del notario por secciones, como `dossierSectionsSchema`. */
export const SeccionesDelDossier = Schema.Struct({
  contract: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      totalMinorUnits: Schema.Int.check(Schema.isGreaterThan(0)),
      currency: Schema.String,
      document: Schema.NullOr(DocumentoDelContrato)
    })
  ),
  sections: Schema.Array(
    Schema.Struct({
      section: Schema.Literals(DOSSIER_SECTIONS),
      reviewedAt: Schema.NullOr(Fecha),
      reviewedBy: Schema.NullOr(Schema.String),
      outdated: Schema.Boolean
    })
  )
});

export const RevisarSeccion = Schema.Struct({
  section: Schema.Literals(DOSSIER_SECTIONS),
  masterHash: Sha256Hex,
  contractSha256: Schema.NullOr(Sha256Hex)
});

export const SubirDocumentoDelContrato = Schema.Struct({ file: Multipart.SingleFileSchema });
