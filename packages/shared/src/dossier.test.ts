import { describe, expect, it } from "vitest";
import {
  DOSSIER_STATUSES,
  dossierArtifactSchema,
  dossierRejectResultSchema,
  dossierSchema,
  dossierShareSchema,
  dossierSignResultSchema,
  notarySignatureSchema,
  publicDossierSchema,
  rejectDossierSchema,
  signDossierSchema
} from "./dossier";

const artifact = {
  kind: "evidence" as const,
  referenceId: "ev1",
  label: "Permiso de obra",
  sha256: "a".repeat(64),
  txid: null,
  uploadSignature: null
};

describe("dossierArtifactSchema", () => {
  it("acepta las tres clases y sha256/txid null antes de anclar", () => {
    for (const kind of ["stage", "evidence", "release"] as const) {
      expect(dossierArtifactSchema.safeParse({ ...artifact, kind }).success).toBe(true);
    }
    expect(dossierArtifactSchema.safeParse({ ...artifact, sha256: null, txid: null }).success).toBe(
      true
    );
  });

  it("la firma de la subida lleva el rol y la fecha, y nada que diga quién es", () => {
    const firma = { role: "developer", signedAt: "2026-11-03T14:22:10.000Z" };
    const con = (uploadSignature: object) =>
      dossierArtifactSchema.safeParse({ ...artifact, uploadSignature }).success;
    expect(con(firma)).toBe(true);
    expect(con({ ...firma, role: "buyer" })).toBe(false);
    expect(con({ ...firma, name: "Ana Torres" })).toBe(false);
  });

  it("rechaza un kind que no sea de las tres clases", () => {
    expect(dossierArtifactSchema.safeParse({ ...artifact, kind: "signature" }).success).toBe(false);
  });
});

describe("dossierSchema", () => {
  it("acepta los tres estados y completeness acotado a 0-100", () => {
    for (const status of DOSSIER_STATUSES) {
      expect(
        dossierSchema.safeParse({
          id: "d1",
          unitId: "u1",
          unitReference: "A-101",
          projectId: "p1",
          projectName: "Torre Norte",
          masterHash: "a".repeat(64),
          compiledAt: new Date().toISOString(),
          status,
          artifacts: [artifact],
          completeness: 80,
          signatureTxid: null,
          signedAt: null,
          rejectionNote: null
        }).success
      ).toBe(true);
    }
  });
});

describe("dossierShareSchema", () => {
  it("acepta la respuesta de compartir con el path público", () => {
    expect(
      dossierShareSchema.safeParse({
        shareToken: "a".repeat(64),
        path: "/public/dossier/abc",
        masterHash: "a".repeat(64)
      }).success
    ).toBe(true);
  });
});

describe("notarySignatureSchema", () => {
  it("signedAt/signatureTxid son null mientras no está firmado", () => {
    expect(
      notarySignatureSchema.safeParse({
        dossierId: "d1",
        unitReference: "A-101",
        projectName: "Torre Norte",
        masterHash: "a".repeat(64),
        signatureTxid: null,
        signedAt: null,
        status: "compiled"
      }).success
    ).toBe(true);
  });
});

const HASH = "a".repeat(64);

describe("rejectDossierSchema", () => {
  it("exige una nota no vacía y no más de 2000 caracteres", () => {
    expect(rejectDossierSchema.safeParse({ note: "", masterHash: HASH }).success).toBe(false);
    expect(
      rejectDossierSchema.safeParse({ note: "x".repeat(2001), masterHash: HASH }).success
    ).toBe(false);
    expect(
      rejectDossierSchema.safeParse({ note: "falta la firma del escribano", masterHash: HASH })
        .success
    ).toBe(true);
  });

  it("exige el hash que el notary vio (H9)", () => {
    expect(rejectDossierSchema.safeParse({ note: "falta el plano" }).success).toBe(false);
  });
});

describe("signDossierSchema", () => {
  it("exige un SHA-256 en hex minúscula", () => {
    expect(signDossierSchema.safeParse({ masterHash: HASH }).success).toBe(true);
    expect(signDossierSchema.safeParse({}).success).toBe(false);
    expect(signDossierSchema.safeParse({ masterHash: "A".repeat(64) }).success).toBe(false);
  });
});

describe("dossierSignResultSchema", () => {
  it("el camino idempotente no manda signedAt ni anchor", () => {
    expect(
      dossierSignResultSchema.safeParse({ dossierId: "d1", masterHash: "a".repeat(64) }).success
    ).toBe(true);
  });
});

describe("dossierRejectResultSchema", () => {
  it("status es siempre el literal 'rejected'", () => {
    expect(
      dossierRejectResultSchema.safeParse({ dossierId: "d1", status: "rejected" }).success
    ).toBe(true);
    expect(dossierRejectResultSchema.safeParse({ dossierId: "d1", status: "signed" }).success).toBe(
      false
    );
  });
});

describe("publicDossierSchema", () => {
  it("no trae id/unitId/projectId/rejectionNote — sin sesión, recortado a propósito", () => {
    const fila = {
      unitReference: "A-101",
      projectName: "Torre Norte",
      masterHash: "a".repeat(64),
      compiledAt: new Date().toISOString(),
      status: "compiled" as const,
      completeness: 50,
      signatureTxid: null,
      signedAt: null,
      artifacts: [artifact]
    };
    expect(publicDossierSchema.safeParse(fila).success).toBe(true);
    expect(publicDossierSchema.safeParse({ ...fila, id: "d1" }).success).toBe(false);
  });
});
