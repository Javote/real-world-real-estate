// Sin dependencias: el front lo importa como valor por `@plataforma/shared/errors`.

/**
 * Los códigos de error que la API manda hoy, cada uno con su status y la clave del diccionario que la
 * web muestra (SPEC-613). Es inventario, no diseño: ninguno es nuevo, y `apps/api/test/error-codes.test.ts`
 * lo cruza contra el código. Donde el diccionario no tiene una clave propia, es la que la web ya muestra
 * por status (`claveDeError`).
 */
export const ERROR_CODES = {
  // Los de `ORPCError` con nombre. `FORBIDDEN` lo manda el guard del HttpApi
  // (`http-api/seguridad.ts`), con el mismo status y mensaje que `authorize`.
  BAD_REQUEST: { status: 400, clave: "error.generic" },
  UNAUTHORIZED: { status: 401, clave: "error.generic" },
  FORBIDDEN: { status: 403, clave: "error.forbidden" },
  NOT_FOUND: { status: 404, clave: "error.notFound" },
  CONFLICT: { status: 409, clave: "error.generic" },
  INTERNAL_SERVER_ERROR: { status: 500, clave: "error.generic" },

  // Declarados con `.errors()` en un procedimiento.
  ALREADY_MEMBER: { status: 409, clave: "admin.error.ALREADY_MEMBER" },
  ANCHOR_QUOTA_EXCEEDED: { status: 429, clave: "developer.error.ANCHOR_QUOTA_EXCEEDED" },
  CERTIFIER_NOT_ELIGIBLE: { status: 400, clave: "admin.error.CERTIFIER_NOT_ELIGIBLE" },
  CONTRACT_DOCUMENT_CHANGED: {
    status: 409,
    clave: "investor.contract.document.error.CONTRACT_DOCUMENT_CHANGED"
  },
  CONTRACT_DOCUMENT_CONFIRMED: {
    status: 409,
    clave: "contract.document.error.CONTRACT_DOCUMENT_CONFIRMED"
  },
  DISPUTE_ALREADY_RESOLVED: { status: 409, clave: "error.generic" },
  DOSSIER_CHANGED: { status: 409, clave: "notary.dossier.error.DOSSIER_CHANGED" },
  DOSSIER_NOT_REJECTABLE: { status: 409, clave: "error.generic" },
  DOSSIER_NOT_REVIEWABLE: { status: 409, clave: "error.generic" },
  DOSSIER_NOT_SIGNABLE: { status: 409, clave: "error.generic" },
  DOSSIER_SIGNED: { status: 409, clave: "error.generic" },
  EVIDENCE_ANCHORED: { status: 409, clave: "error.generic" },
  EVIDENCE_ALREADY_IN_STAGE: { status: 409, clave: "error.generic" },
  EVIDENCE_SIGNED: { status: 409, clave: "error.generic" },
  EVIDENCE_UNATTRIBUTED: { status: 400, clave: "error.generic" },
  PROJECT_CREATION_CLOSED: { status: 403, clave: "developer.error.PROJECT_CREATION_CLOSED" },
  GEOCODER_UNAVAILABLE: { status: 503, clave: "error.generic" },
  INVITATION_ALREADY_PENDING: { status: 409, clave: "admin.error.INVITATION_ALREADY_PENDING" },
  INVITATION_NOT_PENDING: { status: 409, clave: "error.generic" },
  REFUND_WITHOUT_RELEASE: { status: 409, clave: "error.generic" },
  RELATED_RESOURCE_NOT_FOUND: { status: 400, clave: "error.generic" },
  RESOURCE_ALREADY_EXISTS: { status: 409, clave: "error.generic" },
  SURVEY_ALREADY_ANSWERED: { status: 409, clave: "error.generic" },
  STAGE_ALREADY_ADVANCED: { status: 409, clave: "error.generic" },
  STAGE_CREATED_EVENT_NOT_FOUND: { status: 404, clave: "error.notFound" },
  STAGE_EVIDENCE_REQUIRED: { status: 409, clave: "error.generic" },
  STAGE_EVIDENCE_UNATTRIBUTED: { status: 409, clave: "error.generic" },
  EVIDENCE_UNSIGNED: { status: 400, clave: "developer.upload.signature.failed" },
  PASSKEY_REGISTRATION_FAILED: { status: 400, clave: "developer.upload.signature.registerFailed" },
  STAGE_IDENTITY_IMMUTABLE: { status: 409, clave: "error.generic" },
  STAGE_POLICY_INVALID: { status: 400, clave: "error.generic" },
  STAGE_POLICY_DEADLINE_NOT_REACHED: {
    status: 409,
    clave: "stage.error.STAGE_POLICY_DEADLINE_NOT_REACHED"
  },
  STAGE_NOT_CERTIFIED: { status: 409, clave: "error.generic" },
  STAGE_TRANSITION_FORBIDDEN: { status: 403, clave: "error.forbidden" },
  STAGE_THREAD_BEHIND: { status: 409, clave: "stage.error.STAGE_THREAD_BEHIND" },
  STAGE_TRANSITION_INVALID: { status: 409, clave: "error.generic" },
  THREAD_ALREADY_ON_CHAIN: { status: 409, clave: "error.generic" },
  THREAD_ALREADY_OPEN: { status: 409, clave: "error.generic" },
  UNIT_NOT_AVAILABLE: { status: 409, clave: "error.generic" },
  WALLETS_DISABLED: { status: 403, clave: "error.forbidden" },
  WALLET_ALREADY_LINKED: { status: 409, clave: "profile.wallet.error.WALLET_ALREADY_LINKED" },
  WALLET_IN_USE: { status: 409, clave: "profile.wallet.error.WALLET_IN_USE" },
  WALLET_LINK_FAILED: { status: 400, clave: "profile.wallet.error.WALLET_LINK_FAILED" },

  // Los que devuelve el dominio (`TransitionFailure`) sin pasar por `.errors()`.
  STAGE_NOT_FOUND: { status: 404, clave: "error.notFound" },

  // La clave de idempotencia de las altas (SPEC-701 R3), la subida de archivos y su límite, que en la
  // portada pone Multer.
  IDEMPOTENCY_IN_PROGRESS: { status: 409, clave: "error.generic" },
  IDEMPOTENCY_KEY_REUSED: { status: 409, clave: "error.generic" },
  STAGE_ALREADY_COMPLETED: { status: 409, clave: "error.generic" },
  NO_FILES_ACCEPTED: { status: 400, clave: "error.generic" },
  UNSUPPORTED_FILE_TYPE: {
    status: 400,
    clave: "developer.upload.serverRejected.UNSUPPORTED_FILE_TYPE"
  },
  LIMIT_FILE_SIZE: { status: 400, clave: "error.generic" }
} as const satisfies Record<string, { readonly status: number; readonly clave: string }>;

export type ErrorCode = keyof typeof ERROR_CODES;

export const esErrorCode = (codigo: unknown): codigo is ErrorCode =>
  typeof codigo === "string" && Object.hasOwn(ERROR_CODES, codigo);
