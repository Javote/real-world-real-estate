import { z } from "zod";
import { invitationStatusSchema } from "./invitation";

export const inviteCertifierSchema = z.strictObject({
  certifierId: z.string().min(1)
});
export type InviteCertifierInput = z.infer<typeof inviteCertifierSchema>;

export const certifierInvitationSchema = z.strictObject({
  id: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  certifierId: z.string(),
  certifierName: z.string(),
  status: invitationStatusSchema,
  createdAt: z.coerce.date(),
  respondedAt: z.coerce.date().nullable()
});
export type CertifierInvitation = z.infer<typeof certifierInvitationSchema>;
