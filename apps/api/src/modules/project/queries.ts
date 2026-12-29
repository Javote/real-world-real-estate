import type { MembershipRole, UnitStatus } from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import type { Database, UserRole } from "../../db/types.js";
import { anclajeDeLaEvidencia } from "../../domain/anchoring.js";
import type { IdsDeProyectos } from "../../lib/db.js";
import { sql, type Updateable } from "../../lib/kysely.js";
import { ANY_MEMBERSHIP, projectScope } from "../../middlewares/auth.js";
import type { Ejecutor } from "../../platform/audit.js";
import { columnasDeProyecto, estadoDelProyectoSql } from "../../platform/estado-del-proyecto.js";

type Usuario = { id: string; role: UserRole };

/** Los proyectos que ve el usuario, filtrados y en orden, y sus ids como subconsulta. */
export function listado(
  e: Ejecutor,
  { status, city, q, sort, bbox }: typeof Esquemas.FiltroDeProyectos.Type,
  usuario: Usuario
) {
  let query = e
    .selectFrom("Project")
    .select(columnasDeProyecto())
    .where((eb) => projectScope(eb, usuario.role, usuario.id, ANY_MEMBERSHIP));

  if (status) query = query.where(estadoDelProyectoSql(), "=", status);
  if (city) query = query.where("city", "=", city);
  if (q) {
    const patron = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    query = query.where((eb) =>
      eb.or([
        // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
        eb("name", "like", sql<string>`${patron} escape '\\'`),
        // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
        eb("city", "like", sql<string>`${patron} escape '\\'`)
      ])
    );
  }
  if (bbox) {
    // El esquema ya probó que son cuatro números.
    const [minLon, minLat, maxLon, maxLat] = bbox.split(",").map(Number) as [
      number,
      number,
      number,
      number
    ];
    query = query
      .where("longitude", ">=", minLon)
      .where("longitude", "<=", maxLon)
      .where("latitude", ">=", minLat)
      .where("latitude", "<=", maxLat);
  }

  const enOrden = query.$call((qb) => {
    if (sort === "name") return qb.orderBy("name", "asc");
    if (sort === "delivery") {
      return qb
        .orderBy(sql`case when estimatedDelivery is null then 1 else 0 end`)
        .orderBy("estimatedDelivery", "asc");
    }
    return qb.orderBy("createdAt", "desc");
  });
  return { proyectos: enOrden, ids: query.clearSelect().select("Project.id") };
}

export const insertar = (
  e: Ejecutor,
  { id, alta, ahora }: { id: string; alta: typeof Esquemas.CrearProyecto.Type; ahora: Date }
) =>
  e
    .insertInto("Project")
    .values({
      id,
      name: alta.name,
      slug: alta.slug,
      address: alta.address ?? null,
      city: alta.city ?? null,
      country: alta.country ?? null,
      latitude: alta.latitude,
      longitude: alta.longitude,
      totalUnits: alta.totalUnits,
      estimatedDelivery: alta.estimatedDelivery ? new Date(alta.estimatedDelivery) : null,
      createdAt: ahora,
      updatedAt: ahora
    })
    .returning(columnasDeProyecto());

export const actualizar = (e: Ejecutor, id: string, cambio: Updateable<Database["Project"]>) =>
  e.updateTable("Project").set(cambio).where("id", "=", id).returning(columnasDeProyecto());

export const borrar = (e: Ejecutor, id: string) => e.deleteFrom("Project").where("id", "=", id);

/** A los compradores de un proyecto los ven su developer y el admin; el resto, solo a sí mismo (M2-D1). */
export const miembros = (e: Ejecutor, projectId: string, quien: Usuario) =>
  e
    .selectFrom("ProjectMember")
    .innerJoin("User", "User.id", "ProjectMember.userId")
    .select([
      "ProjectMember.id",
      "ProjectMember.userId",
      "ProjectMember.projectId",
      "ProjectMember.membershipRole",
      "ProjectMember.createdAt",
      "User.email",
      "User.fullName",
      "User.role"
    ])
    .where("ProjectMember.projectId", "=", projectId)
    .$if(quien.role !== "admin" && quien.role !== "developer", (consulta) =>
      consulta.where((eb) =>
        eb.or([
          eb("ProjectMember.membershipRole", "!=", "buyer"),
          eb("ProjectMember.userId", "=", quien.id)
        ])
      )
    );

const etapasDe = (e: Ejecutor, projectId: string) =>
  e
    .selectFrom("Stage")
    .selectAll()
    .where("projectId", "=", projectId)
    .orderBy("sequenceOrder", "asc")
    .execute();

/** El proyecto con sus etapas y sus miembros, en un solo viaje. La guarda ya probó que existe. */
export async function detalle(e: Ejecutor, id: string, quien: Usuario) {
  const [proyecto, stages, susMiembros] = await Promise.all([
    e
      .selectFrom("Project")
      .select(columnasDeProyecto())
      .where("id", "=", id)
      .executeTakeFirstOrThrow(),
    etapasDe(e, id),
    miembros(e, id, quien).execute()
  ]);
  return { ...proyecto, stages, miembros: susMiembros };
}

export const insertarMiembro = (
  e: Ejecutor,
  miembro: {
    id: string;
    userId: string;
    projectId: string;
    membershipRole: MembershipRole;
    createdAt: Date;
  }
) => e.insertInto("ProjectMember").values(miembro).returningAll();

export async function paraInvitar(e: Ejecutor, projectId: string, certifierId: string) {
  const [proyecto, certifier, yaMiembro] = await Promise.all([
    e.selectFrom("Project").select("id").where("id", "=", projectId).executeTakeFirst(),
    e
      .selectFrom("User")
      .select(["role", "isActive"])
      .where("id", "=", certifierId)
      .executeTakeFirst(),
    e
      .selectFrom("ProjectMember")
      .select("id")
      .where("projectId", "=", projectId)
      .where("userId", "=", certifierId)
      .where("membershipRole", "=", "verifier")
      .executeTakeFirst()
  ]);
  return { proyecto, certifier, yaMiembro };
}

export const insertarInvitacion = (
  e: Ejecutor,
  invitacion: {
    id: string;
    projectId: string;
    certifierId: string;
    createdById: string;
    createdAt: Date;
  }
) => e.insertInto("CertifierInvitation").values({ ...invitacion, status: "pending" });

export const documentos = (e: Ejecutor, projectId: string) =>
  e
    .selectFrom("Evidence")
    .leftJoin("OnChainEvent", (join) =>
      join.on("OnChainEvent.id", "=", anclajeDeLaEvidencia(sql.ref("Evidence.id")))
    )
    .select([
      "Evidence.id as id",
      "Evidence.stageId as stageId",
      "Evidence.evidenceType as evidenceType",
      "Evidence.category as category",
      "Evidence.authoritative as authoritative",
      "Evidence.originalFilename as originalFilename",
      "Evidence.mimeType as mimeType",
      "Evidence.sizeBytes as sizeBytes",
      "Evidence.sha256Hash as sha256Hash",
      "Evidence.uploadedAt as uploadedAt",
      "OnChainEvent.txid as txid",
      "OnChainEvent.status as anchorStatus"
    ])
    .where("Evidence.projectId", "=", projectId)
    .orderBy("Evidence.uploadedAt", "desc")
    .execute();

export const unidades = (e: Ejecutor, projectId: string) =>
  e
    .selectFrom("Unit")
    .select(["id", "unitReference", "floor", "status"])
    .where("projectId", "=", projectId)
    .orderBy("floor", "desc")
    .$narrowType<{ status: UnitStatus }>()
    .execute();

/** Los proyectos de la organización que construye este, como subconsulta. */
export const proyectosDelDeveloper = (e: Ejecutor, projectId: string) =>
  e
    .selectFrom("Project")
    .select("Project.id")
    .where("organizationId", "in", (eb) =>
      eb
        .selectFrom("Project as este")
        .select("este.organizationId")
        .where("este.id", "=", projectId)
    );

export async function perfilDelDeveloper(
  e: Ejecutor,
  projectId: string,
  suyos: ReturnType<typeof proyectosDelDeveloper> & IdsDeProyectos
) {
  const [organizacion, proyectos, ventas] = await Promise.all([
    e
      .selectFrom("Organization")
      .innerJoin("Project", "Project.organizationId", "Organization.id")
      .select([
        "Organization.id",
        "Organization.name",
        "Organization.slug",
        "Organization.bio",
        "Organization.foundedYear"
      ])
      .where("Project.id", "=", projectId)
      .executeTakeFirst(),
    suyos.clearSelect().select(columnasDeProyecto()).orderBy("createdAt", "desc").execute(),
    e
      .selectFrom("Unit")
      .select((eb) => [
        eb.fn.countAll<number>().as("unidades"),
        eb.fn.count<number>("investorId").distinct().as("inversores")
      ])
      .where("projectId", "in", suyos)
      .where("status", "=", "sold")
      .executeTakeFirstOrThrow()
  ]);
  return { organizacion, proyectos, ventas };
}

/** Las etapas del proyecto, y cuáles tienen un hilo: algún evento con `outputRef`. */
export async function etapas(e: Ejecutor, projectId: string) {
  const [filas, conHilo] = await Promise.all([
    etapasDe(e, projectId),
    e
      .selectFrom("OnChainEvent")
      .select("stageId")
      .distinct()
      .where("stageId", "in", (eb) =>
        eb.selectFrom("Stage").select("Stage.id").where("Stage.projectId", "=", projectId)
      )
      .where("outputRef", "is not", null)
      .execute()
  ]);
  return { filas, conHilo };
}

/** La etapa si es de ese proyecto, con su política. */
export const etapaConPolitica = (
  e: Ejecutor,
  { projectId, stageId }: { projectId: string; stageId: string }
) =>
  e
    .selectFrom("Stage")
    .leftJoin("StagePolicy", "StagePolicy.stageId", "Stage.id")
    .selectAll("Stage")
    .select(["StagePolicy.signers as signers", "StagePolicy.deadline as deadline"])
    .where("Stage.id", "=", stageId)
    .where("Stage.projectId", "=", projectId)
    .executeTakeFirst();

/** Lo que se hizo en la etapa: la evidencia, el último paquete y los eventos, en un solo viaje. */
export async function obraDeLaEtapa(e: Ejecutor, stageId: string) {
  const [evidences, bundle, events] = await Promise.all([
    e
      .selectFrom("Evidence")
      .select([
        "id",
        "evidenceType",
        "category",
        "authoritative",
        "originalFilename",
        "mimeType",
        "sizeBytes",
        "sha256Hash",
        "uploadedAt",
        "photoTakenAt",
        "photoLatitudeE6",
        "photoLongitudeE6"
      ])
      .where("stageId", "=", stageId)
      .orderBy("uploadedAt", "asc")
      .execute(),
    e
      .selectFrom("EvidenceBundle")
      .select(["id", "commitmentHash", "createdAt"])
      .where("stageId", "=", stageId)
      .orderBy("createdAt", "desc")
      .limit(1)
      .executeTakeFirst(),
    e
      .selectFrom("OnChainEvent")
      .select(["eventType", "toState", "commitment", "txid", "status", "outputRef", "createdAt"])
      .where("stageId", "=", stageId)
      .orderBy("eventIndex", "asc")
      .execute()
  ]);
  return { evidences, bundle, events };
}
