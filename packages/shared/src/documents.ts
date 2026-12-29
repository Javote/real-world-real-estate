import { z } from "zod";
import { sha256HexSchema } from "./hashes";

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
