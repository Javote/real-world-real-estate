import { describe, expect, it } from "vitest";
import { certifierInvitationSchema, inviteCertifierSchema } from "./certifier";

describe("inviteCertifierSchema", () => {
  it("rechaza un certifierId vacío", () => {
    expect(inviteCertifierSchema.safeParse({ certifierId: "" }).success).toBe(false);
    expect(inviteCertifierSchema.safeParse({ certifierId: "u1" }).success).toBe(true);
  });
});

describe("certifierInvitationSchema", () => {
  it("respondedAt es null mientras la invitación sigue pendiente", () => {
    expect(
      certifierInvitationSchema.safeParse({
        id: "ci1",
        projectId: "p1",
        projectName: "Torre Norte",
        certifierId: "u1",
        certifierName: "Cert Uno",
        status: "pending",
        createdAt: new Date().toISOString(),
        respondedAt: null
      }).success
    ).toBe(true);
  });

  it("rechaza un status que no sea de los tres de la invitación", () => {
    expect(
      certifierInvitationSchema.safeParse({
        id: "ci1",
        projectId: "p1",
        projectName: "Torre Norte",
        certifierId: "u1",
        certifierName: "Cert Uno",
        status: "expired",
        createdAt: new Date().toISOString(),
        respondedAt: null
      }).success
    ).toBe(false);
  });
});
