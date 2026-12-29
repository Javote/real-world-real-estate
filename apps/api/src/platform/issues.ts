import { type Schema, SchemaIssue } from "effect";

const formatear = SchemaIssue.makeFormatterStandardSchemaV1();

/** Lo que oRPC manda en `data.issues`: dónde y qué, sin los códigos propios de Zod. */
export const issuesDe = (error: Schema.SchemaError) =>
  formatear(error.issue).issues.map((issue) => ({
    path: issue.path as ReadonlyArray<string | number>,
    message: issue.message
  }));
