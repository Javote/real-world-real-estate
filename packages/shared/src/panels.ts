import { z } from "zod";
import { dossierIdSchema } from "./ids";

const kpiPendiente = z.number().int().nonnegative().nullable();

export const notaryKpisSchema = z.strictObject({
  pendingDossiers: kpiPendiente,
  verified: kpiPendiente,
  signed: kpiPendiente,
  unitsUnderReview: kpiPendiente
});
export type NotaryKpis = z.infer<typeof notaryKpisSchema>;

export const pendingDossierSchema = z.strictObject({
  dossierId: dossierIdSchema,
  unitLabel: z.string(),
  investorName: z.string(),
  completeness: z.number().int().min(0).max(100)
});
export type PendingDossier = z.infer<typeof pendingDossierSchema>;
