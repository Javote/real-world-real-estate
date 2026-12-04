import { Schema, SchemaTransformation } from "effect";
import { DOSSIER_STATUSES } from "../dossier";

// Los mismos patrones y mensajes que `params.ts` y `hashes.ts`: un id, un hash o un TXID que oRPC
// rechaza, el HttpApi también. La `u` no cambia qué aceptan: sin ella, `isPattern` no lleva el
// `pattern` al OpenAPI.
export const Cuid = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9]{23}$/u, { message: "No tiene forma de id válido" })
);
export const Sha256Hex = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{64}$/u, {
    message: "No es un SHA-256 en hex minúscula de 64 caracteres"
  })
);
export const Txid = Schema.String.check(
  Schema.isPattern(/^[0-9a-fA-F]{64}$/u, { message: "No es un TXID: hex de 64 caracteres" })
);

/** Una fecha viaja como string ISO en UTC (`date-time` en el OpenAPI, como en oRPC); adentro, `Date`. */
export const Fecha = Schema.String.annotate({ format: "date-time" }).pipe(
  Schema.decodeTo(Schema.Date, SchemaTransformation.dateFromString)
);

export const DossierArtifact = Schema.Struct({
  kind: Schema.Literals(["stage", "evidence", "release"]),
  referenceId: Schema.String,
  label: Schema.String,
  sha256: Schema.NullOr(Sha256Hex),
  txid: Schema.NullOr(Txid)
});

export const Dossier = Schema.Struct({
  id: Schema.String,
  unitId: Schema.String,
  unitReference: Schema.String,
  projectId: Schema.String,
  projectName: Schema.String,
  masterHash: Sha256Hex,
  compiledAt: Fecha,
  status: Schema.Literals(DOSSIER_STATUSES),
  artifacts: Schema.Array(DossierArtifact),
  completeness: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  signatureTxid: Schema.NullOr(Txid),
  signedAt: Schema.NullOr(Fecha),
  rejectionNote: Schema.NullOr(Schema.String)
});
