import { z } from "zod";
import { evidenceRejectionSchema } from "./evidence-files";
import { EVIDENCE_MAX_FILES } from "./evidence-rules";
import { sha256HexSchema, txidSchema } from "./hashes";
import type { MerkleStep } from "./merkle";
import { onChainEventSchema, onChainEventStatusSchema, STAGE_TRANSITION_ERRORS } from "./stage";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

export const EVIDENCE_TYPES = ["document", "photo", "certificate"] as const;
export const evidenceTypeSchema = z.enum(EVIDENCE_TYPES);
export type EvidenceType = z.infer<typeof evidenceTypeSchema>;

const MULTIPART_BOOLEAN_TRUE = new Set(["true", "on", "1"]);
const MULTIPART_BOOLEAN_FALSE = new Set(["false", "off", "0", ""]);

const multipartBooleanSchema = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (v === undefined) return false;
    const normalizado = v.toLowerCase();
    if (MULTIPART_BOOLEAN_TRUE.has(normalizado)) return true;
    if (MULTIPART_BOOLEAN_FALSE.has(normalizado)) return false;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Valor booleano no reconocido" });
    return z.NEVER;
  });

export const stageEvidenceUploadSchema = z.object({
  evidenceType: evidenceTypeSchema,
  category: z.string().min(1),
  description: z.string().max(2000).optional(),
  authoritative: multipartBooleanSchema,
  issuingAuthority: z
    .string()
    .max(200)
    .optional()
    .transform((v) => v?.trim() || null),
  // Opcional en el schema para que su falta sea `EVIDENCE_UNSIGNED` y no un 400 genérico (D-112).
  signature: z
    .string()
    .max(16_384)
    .optional()
    .describe(
      "The WebAuthn assertion (AuthenticationResponseJSON, as JSON) of the uploader's passkey over SHA-256 of `propnexus/evidencia/v1`, the stage id and each file's SHA-256, one per line, in upload order"
    )
});
export type StageEvidenceUploadInput = z.infer<typeof stageEvidenceUploadSchema>;

export const EVIDENCE_UNATTRIBUTED = "EVIDENCE_UNATTRIBUTED" as const;

/**
 * Evidencia sin firmar (D-028): declarada `authoritative` sin decir qué autoridad la emitió.
 * La rechazan el upload y el `PATCH`; la transición a `Completed` la sigue frenando por las
 * filas anteriores.
 */
export function evidenciaSinAtribuir(evidencia: {
  authoritative: boolean;
  issuingAuthority: string | null | undefined;
}): boolean {
  return evidencia.authoritative && !evidencia.issuingAuthority?.trim();
}

export const evidenceSchema = z.strictObject({
  id: z.string(),
  projectId: z.string(),
  stageId: z.string().nullable(),
  uploadedById: z.string(),
  evidenceType: evidenceTypeSchema,
  category: z.string(),
  authoritative: z.boolean(),
  originalFilename: z.string(),
  storedFilename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  sha256Hash: sha256HexSchema,
  uploadedAt: z.coerce.date(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date()
});
export type EvidenceResponse = z.infer<typeof evidenceSchema>;

export const stageEvidenceSummarySchema = z.strictObject({
  id: z.string(),
  evidenceType: evidenceTypeSchema,
  category: z.string(),
  authoritative: z.boolean(),
  originalFilename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  sha256Hash: sha256HexSchema,
  uploadedAt: z.coerce.date(),
  photoTakenAt: z
    .string()
    .nullable()
    .describe(
      "Camera clock time declared by the photo's EXIF, unverified; no zone unless declared"
    ),
  photoLatitudeE6: z
    .number()
    .int()
    .nullable()
    .describe("Latitude declared by the photo's EXIF, unverified, in millionths of a degree"),
  photoLongitudeE6: z
    .number()
    .int()
    .nullable()
    .describe("Longitude declared by the photo's EXIF, unverified, in millionths of a degree")
});
export type StageEvidenceSummary = z.infer<typeof stageEvidenceSummarySchema>;

export const updateEvidenceSchema = z.object({
  category: z.string().min(1).optional(),
  authoritative: z.boolean().optional(),
  issuingAuthority: z
    .string()
    .max(200)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v?.trim() || null)),
  evidenceType: evidenceTypeSchema.optional(),
  stageId: z.string().nullable().optional()
});
export type UpdateEvidenceInput = z.infer<typeof updateEvidenceSchema>;

export const anchorDocumentSchema = z.strictObject({ evidenceId: z.string().min(1) });
export type AnchorDocumentInput = z.infer<typeof anchorDocumentSchema>;

export const developerDocumentListQuerySchema = z.object({
  status: z.enum(["anchored", "pending"]).optional()
});
export type DeveloperDocumentListQuery = z.infer<typeof developerDocumentListQuerySchema>;

export const projectDocumentSchema = z.strictObject({
  id: z.string(),
  stageId: z.string().nullable(),
  evidenceType: evidenceTypeSchema,
  category: z.string(),
  authoritative: z.boolean(),
  originalFilename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  sha256Hash: sha256HexSchema,
  uploadedAt: z.coerce.date(),
  txid: txidSchema.nullable(),
  anchorStatus: onChainEventStatusSchema
});
export type ProjectDocument = z.infer<typeof projectDocumentSchema>;

export const developerDocumentSchema = z.strictObject({
  id: z.string(),
  filename: z.string(),
  category: z.string(),
  authoritative: z.boolean(),
  sha256Hash: sha256HexSchema.nullable(),
  uploadedAt: z.coerce.date(),
  txid: txidSchema.nullable(),
  anchorStatus: onChainEventStatusSchema.nullable()
});
export type DeveloperDocument = z.infer<typeof developerDocumentSchema>;

export const merkleStepSchema = z.strictObject({
  sibling: sha256HexSchema,
  position: z.enum(["left", "right"])
});
const _merkleStepSchemaMatchesInterface: Equal<z.infer<typeof merkleStepSchema>, MerkleStep> = true;
void _merkleStepSchemaMatchesInterface;

const base64urlSchema = z.string().regex(/^[\w-]+$/);

/**
 * La firma de quien subió la evidencia, con lo que hace falta para verificarla sin la API: el challenge
 * es el SHA-256 de `mensajeDelLote(stageId, fileHashes)` (D-112, SPEC-902).
 */
export const evidenceSignatureProofSchema = z.strictObject({
  stageId: z.string(),
  fileHashes: z.array(sha256HexSchema).min(1).max(EVIDENCE_MAX_FILES),
  /** La clave COSE de la passkey. */
  publicKey: base64urlSchema,
  authenticatorData: base64urlSchema,
  clientDataJSON: base64urlSchema,
  signature: base64urlSchema,
  signedAt: z.iso.datetime()
});
export type EvidenceSignatureProof = z.infer<typeof evidenceSignatureProofSchema>;

export const evidenceProofSchema = z.strictObject({
  merkleRoot: sha256HexSchema,
  leaf: sha256HexSchema,
  proof: z.array(merkleStepSchema),
  signerUserId: z.string(),
  signature: evidenceSignatureProofSchema.nullable(),
  anchorStatus: z.string().nullable(),
  txid: txidSchema.nullable(),
  timestamp: z.iso.datetime().nullable()
});
export type EvidenceProof = z.infer<typeof evidenceProofSchema>;

export const bundleFilesSchema = z.strictObject({
  bundleId: z.string(),
  merkleRoot: sha256HexSchema,
  files: z.array(
    z.strictObject({
      evidenceId: z.string(),
      sha256Hash: sha256HexSchema,
      filename: z.string().nullable()
    })
  )
});
export type BundleFiles = z.infer<typeof bundleFilesSchema>;

/** Por qué una etapa con evidencia nueva sigue `Pending`: la reconciliación la retoma (SPEC-902 G0-3). */
export const stageStartBlockedSchema = z.enum([
  STAGE_TRANSITION_ERRORS.deadlineNotReached,
  STAGE_TRANSITION_ERRORS.threadBehind
]);

export const stageEvidenceUploadResultSchema = z.strictObject({
  evidences: z.array(evidenceSchema).min(1).max(EVIDENCE_MAX_FILES),
  rejected: z.array(evidenceRejectionSchema).max(EVIDENCE_MAX_FILES),
  bundleId: z.string(),
  merkleRoot: sha256HexSchema,
  anchor: onChainEventSchema,
  stageStartBlocked: stageStartBlockedSchema.nullable()
});
export type StageEvidenceUploadResult = z.infer<typeof stageEvidenceUploadResultSchema>;
