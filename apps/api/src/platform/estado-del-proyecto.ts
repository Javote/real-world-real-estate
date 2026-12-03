import type { ProjectStatus } from "@plataforma/shared";
import { sql } from "../lib/kysely.js";

/**
 * `estadoDelProyecto` de `shared`, en SQL: se lee de las etapas y la columna `Project.status` no se
 * mira. Va en un `select` o un `where` de una consulta que tenga `Project` en el `from`.
 * `estado-del-proyecto.test.ts` lo compara con la función.
 */
export const estadoDelProyectoSql = () => sql<ProjectStatus>`case
  when not exists (select 1 from "Stage" as "etapa" where "etapa"."projectId" = "Project"."id" and "etapa"."state" <> 'Pending') then 'planning'
  when not exists (select 1 from "Stage" as "etapa" where "etapa"."projectId" = "Project"."id" and "etapa"."state" <> 'Completed') then 'completed'
  else 'in_progress'
end`;

/** Las columnas de `Project` que salen al cliente, con el estado calculado en lugar del guardado. */
export const columnasDeProyecto = () =>
  [
    "Project.id",
    "Project.name",
    "Project.slug",
    "Project.address",
    "Project.city",
    "Project.country",
    "Project.latitude",
    "Project.longitude",
    "Project.totalUnits",
    "Project.estimatedDelivery",
    "Project.organizationId",
    "Project.coverUpdatedAt",
    "Project.createdAt",
    "Project.updatedAt",
    estadoDelProyectoSql().as("status")
  ] as const;
