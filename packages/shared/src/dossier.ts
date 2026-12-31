import { z } from "zod";
import { contractDocumentSchema } from "./contract";
import { sha256HexSchema, txidSchema } from "./hashes";
import { dossierIdSchema, projectIdSchema, unitIdSchema } from "./ids";
import { onChainEventSchema } from "./stage";

/** Quién puede subir evidencia, y por lo tanto firmarla con su passkey (D-112). */
export const EVIDENCE_SIGNER_ROLES = ["admin", "developer"] as const;
export type EvidenceSignerRole = (typeof EVIDENCE_SIGNER_ROLES)[number];

export const dossierArtifactSchema = z.strictObject({
  kind: z.enum(["stage", "evidence", "release"]),
  referenceId: z.string(),
  label: z.string(),
  sha256: sha256HexSchema.nullable(),
  txid: txidSchema.nullable(),
  /** La firma de quien subió la evidencia, solo si verifica: el rol, nunca el nombre (SPEC-902, decisión 17). */
  uploadSignature: z
    .strictObject({ role: z.enum(EVIDENCE_SIGNER_ROLES), signedAt: z.coerce.date() })
    .nullable()
});
export type DossierArtifact = z.infer<typeof dossierArtifactSchema>;

export const DOSSIER_STATUSES = ["compiled", "signed", "rejected"] as const;
export const dossierStatusSchema = z.enum(DOSSIER_STATUSES);
export type DossierStatus = z.infer<typeof dossierStatusSchema>;

export const dossierSchema = z.strictObject({
  id: dossierIdSchema,
  unitId: unitIdSchema,
  unitReference: z.string(),
  projectId: projectIdSchema,
  projectName: z.string(),
  masterHash: sha256HexSchema,
  compiledAt: z.coerce.date(),
  status: dossierStatusSchema,
  artifacts: z.array(dossierArtifactSchema),
  completeness: z.number().int().min(0).max(100),
  signatureTxid: txidSchema.nullable(),
  signedAt: z.coerce.date().nullable(),
  rejectionNote: z.string().nullable()
});
export type Dossier = z.infer<typeof dossierSchema>;

/** Las secciones que revisa el notario (M2-D1 §Notary, captura 52). */
export const DOSSIER_SECTIONS = ["identity", "legal", "financial"] as const;
export const dossierSectionSchema = z.enum(DOSSIER_SECTIONS);
export type DossierSection = z.infer<typeof dossierSectionSchema>;

/**
 * Lo que el notario revisa además de los artefactos: el contrato, y qué secciones ya revisó alguien.
 * `outdated`: la constancia existe, pero lo que se revisó cambió después.
 */
export const dossierSectionsSchema = z.strictObject({
  contract: z
    .strictObject({
      id: z.string(),
      totalMinorUnits: z.number().int().positive(),
      currency: z.string(),
      document: contractDocumentSchema.nullable()
    })
    .nullable(),
  sections: z.array(
    z.strictObject({
      section: dossierSectionSchema,
      reviewedAt: z.coerce.date().nullable(),
      reviewedBy: z.string().nullable(),
      outdated: z.boolean()
    })
  )
});
export type DossierSections = z.infer<typeof dossierSectionsSchema>;

/** Con lo que el notario tenía a la vista: el hash del dossier y el del PDF del contrato, si había. */
export const reviewDossierSectionSchema = z.strictObject({
  section: dossierSectionSchema,
  masterHash: sha256HexSchema,
  contractSha256: sha256HexSchema.nullable()
});
export type ReviewDossierSectionInput = z.infer<typeof reviewDossierSectionSchema>;

export const dossierShareSchema = z.strictObject({
  shareToken: z.string(),
  path: z.string(),
  masterHash: sha256HexSchema
});
export type DossierShare = z.infer<typeof dossierShareSchema>;

export const notarySignatureSchema = z.strictObject({
  dossierId: dossierIdSchema,
  unitReference: z.string(),
  projectName: z.string(),
  masterHash: sha256HexSchema,
  signatureTxid: txidSchema.nullable(),
  signedAt: z.coerce.date().nullable(),
  status: dossierStatusSchema
});
export type NotarySignature = z.infer<typeof notarySignatureSchema>;

/**
 * Firmar y rechazar llevan el `masterHash` que el notary revisó: si no es el vigente, lo que vio ya no
 * es lo que compromete el dossier (AUDITORIA-2026-12-01 H9, D-026).
 */
export const signDossierSchema = z.strictObject({ masterHash: sha256HexSchema });
export type SignDossierInput = z.infer<typeof signDossierSchema>;

export const rejectDossierSchema = z.strictObject({
  note: z.string().min(1).max(2000),
  masterHash: sha256HexSchema
});
export type RejectDossierInput = z.infer<typeof rejectDossierSchema>;

export const dossierSignResultSchema = z.strictObject({
  dossierId: dossierIdSchema,
  masterHash: sha256HexSchema,
  signedAt: z.coerce.date().optional(),
  anchor: onChainEventSchema.optional()
});
export type DossierSignResult = z.infer<typeof dossierSignResultSchema>;

export const dossierRejectResultSchema = z.strictObject({
  dossierId: dossierIdSchema,
  status: z.literal("rejected")
});
export type DossierRejectResult = z.infer<typeof dossierRejectResultSchema>;

export const publicDossierSchema = z.strictObject({
  unitReference: z.string(),
  projectName: z.string(),
  masterHash: sha256HexSchema,
  compiledAt: z.coerce.date(),
  status: dossierStatusSchema,
  completeness: z.number().int().min(0).max(100),
  signatureTxid: txidSchema.nullable(),
  signedAt: z.coerce.date().nullable(),
  artifacts: z.array(dossierArtifactSchema)
});
export type PublicDossier = z.infer<typeof publicDossierSchema>;
