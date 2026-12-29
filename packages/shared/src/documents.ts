import { z } from "zod";
import { sha256HexSchema, txidSchema } from "./hashes";
import { onChainEventStatusSchema } from "./stage";

export const EVIDENCE_TYPES = ["document", "photo", "certificate"] as const;
export const evidenceTypeSchema = z.enum(EVIDENCE_TYPES);
export type EvidenceType = z.infer<typeof evidenceTypeSchema>;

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
