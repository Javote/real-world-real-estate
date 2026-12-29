import { Effect, Schema, SchemaTransformation } from "effect";
import { byteLength, PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARS, userRoleSchema } from "../auth";
import { DISPUTE_OUTCOMES, DISPUTE_STATUSES } from "../disputes";
import { DOSSIER_STATUSES, EVIDENCE_SIGNER_ROLES } from "../dossier";
import type { NotificationId, UnitId } from "../ids";
import { NOTIFICATION_CATEGORIES } from "../notifications";
import { ONCHAIN_EVENT_STATUSES, ONCHAIN_EVENT_TYPES, STAGE_STATES } from "../stage";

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
