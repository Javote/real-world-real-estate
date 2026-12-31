import { z } from "zod";
import { type StageState, stageSchema } from "./stage";

export const PROJECT_STATUSES = ["planning", "in_progress", "completed"] as const;
export const projectStatusSchema = z.enum(PROJECT_STATUSES);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

/**
 * El estado del proyecto sale de sus etapas al leer, y nadie lo escribe (M2-D1, "My Projects": la
 * pastilla lee el *Stage state*), y la base no lo guarda. La API lo calcula en SQL con la misma regla
 * (`apps/api/src/platform/estado-del-proyecto.ts`); un test compara las dos.
 */
export function estadoDelProyecto(etapas: readonly StageState[]): ProjectStatus {
  if (etapas.every((e) => e === "Pending")) return "planning";
  if (etapas.every((e) => e === "Completed")) return "completed";
  return "in_progress";
}

export const MEMBERSHIP_ROLES = ["developer", "buyer", "verifier"] as const;
export const membershipRoleSchema = z.enum(MEMBERSHIP_ROLES);
export type MembershipRole = z.infer<typeof membershipRoleSchema>;

export const projectSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  totalUnits: z.number().int().nonnegative(),
  estimatedDelivery: z.coerce.date().nullable(),
  status: projectStatusSchema,
  organizationId: z.string().nullable(),
  coverUpdatedAt: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date()
});
export type ProjectResponse = z.infer<typeof projectSchema>;

export const projectListItemSchema = projectSchema.extend({
  stages: z.array(stageSchema)
});
export type ProjectListItem = z.infer<typeof projectListItemSchema>;
