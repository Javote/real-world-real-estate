import type { MembershipRole, UserRole } from "../db/types.js";
import { agrupar } from "../lib/arrays.js";
import { db, type IdsDeProyectos } from "../lib/db.js";
import { projectScope } from "../middlewares/auth.js";
import { codigoDeRestriccion } from "../middlewares/errorHandler.js";

type ManejadoresDeRestriccion = {
  RESOURCE_ALREADY_EXISTS: (opts: { message: string }) => unknown;
  RELATED_RESOURCE_NOT_FOUND: (opts: { message: string }) => unknown;
};

export function relanzarRestriccionComoOrpc(err: unknown, errors: ManejadoresDeRestriccion): never {
  const restriccion = codigoDeRestriccion(err);

  if (
    restriccion === "SQLITE_CONSTRAINT_UNIQUE" ||
    restriccion === "SQLITE_CONSTRAINT_PRIMARYKEY"
  ) {
    throw errors.RESOURCE_ALREADY_EXISTS({ message: "Resource already exists" });
  }
  if (restriccion === "SQLITE_CONSTRAINT_FOREIGNKEY") {
    throw errors.RELATED_RESOURCE_NOT_FOUND({ message: "A referenced resource does not exist" });
  }

  throw err;
}

/** Los proyectos con sus etapas, las dos lecturas en el mismo viaje. `ids` son los mismos proyectos. */
export async function conStages<P extends { id: string }>(
  proyectos: { execute(): Promise<P[]> },
  ids: IdsDeProyectos
) {
  const [filas, stages] = await Promise.all([
    proyectos.execute(),
    db
      .selectFrom("Stage")
      .selectAll()
      .where("projectId", "in", ids)
      .orderBy("sequenceOrder", "asc")
      .execute()
  ]);
  const stagesDe = agrupar(stages, (s) => s.projectId);
  return filas.map((p) => ({ ...p, stages: stagesDe.get(p.id) ?? [] }));
}

/** Los ids de los proyectos del usuario, para usar como subconsulta: la lista no va y vuelve. */
export function proyectosDe(
  user: { id: string; role: UserRole },
  membresias: MembershipRole[] = ["developer", "buyer", "verifier"]
) {
  return db
    .selectFrom("Project")
    .select("Project.id")
    .where((eb) => projectScope(eb, user.role, user.id, membresias));
}

export const EVIDENCE_SAFE_COLUMNS = [
  "id",
  "projectId",
  "stageId",
  "uploadedById",
  "evidenceType",
  "category",
  "authoritative",
  "originalFilename",
  "storedFilename",
  "mimeType",
  "sizeBytes",
  "sha256Hash",
  "uploadedAt",
  "createdAt",
  "updatedAt"
] as const;
