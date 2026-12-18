import {
  addProjectMemberSchema,
  buildingSchematicFloorSchema,
  certifierInvitationSchema,
  createProjectSchema,
  cuidParamSchema,
  developerProfileSchema,
  inviteCertifierSchema,
  projectDetailSchema,
  projectDocumentSchema,
  projectListItemSchema,
  projectListQuerySchema,
  projectMemberSchema,
  projectMemberWithUserSchema,
  projectSchema,
  type UnitStatus,
  type UserRole,
  updateProjectSchema
} from "@plataforma/shared";
import { Router } from "express";
import { z } from "zod";
import { createId } from "../db/id.js";
import { anclajeDeLaEvidencia } from "../domain/anchoring.js";
import { listarInvitacionesACertificar } from "../domain/certifier-invitation.js";
import { agregadosDeProyectos } from "../domain/project-aggregates.js";
import { reconciliarParaLectura } from "../domain/reconcile.js";
import { agrupar, en, porReferencia } from "../lib/arrays.js";
import { db } from "../lib/db.js";
import { sql } from "../lib/kysely.js";
import { conUsuario, delegarAOrpc, OpenAPIHandler, ORPCError, orpc, os } from "../lib/orpc.js";
import {
  ANY_MEMBERSHIP,
  authenticate,
  authorize,
  CUALQUIER_ROL,
  projectScope
} from "../middlewares/auth.js";
import { paramValidator } from "../middlewares/validate-params.js";
import { entorno } from "../platform/config.js";
import { columnasDeProyecto, estadoDelProyectoSql } from "../platform/estado-del-proyecto.js";
import { writeAuditLog } from "../utils/audit.js";
import { conStages, relanzarRestriccionComoOrpc } from "./_shared.js";

const PREFIJO_ABSOLUTO = "/api/v1/projects";

const router = Router();

router.param("id", paramValidator(cuidParamSchema));

router.use(authenticate);

const projectListProcedure = orpc
  .route({ method: "GET", path: "/" })
  .input(projectListQuerySchema)
  .output(z.array(projectListItemSchema))
  .handler(async ({ input, context }) => {
    const { status, city, q, sort, bbox } = input;

    let query = db.selectFrom("Project").select(columnasDeProyecto());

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
      const partes = bbox.split(",").map(Number);
      const minLon = en(partes, 0);
      const minLat = en(partes, 1);
      const maxLon = en(partes, 2);
      const maxLat = en(partes, 3);
      query = query
        .where("longitude", ">=", minLon)
        .where("longitude", "<=", maxLon)
        .where("latitude", ">=", minLat)
        .where("latitude", "<=", maxLat);
    }

    query = query.where((eb) =>
      projectScope(eb, context.user.role, context.user.id, ANY_MEMBERSHIP)
    );

    return conStages(
      query.$call((qb) => {
        if (sort === "name") return qb.orderBy("name", "asc");
        if (sort === "delivery")
          return qb
            .orderBy(sql`case when estimatedDelivery is null then 1 else 0 end`)
            .orderBy("estimatedDelivery", "asc");
        return qb.orderBy("createdAt", "desc");
      }),
      query.clearSelect().select("Project.id")
    );
  });
const projectListHandler = new OpenAPIHandler({ projectListProcedure });

router.get(
  "/",
  authorize({
    roles: CUALQUIER_ROL,
    acceso: { scopeEnQuery: "projectScope(cualquier membresía)" }
  }),
  delegarAOrpc(projectListHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const createProjectProcedure = orpc
  .errors({
    PROJECT_CREATION_CLOSED: { status: 403, message: "Project creation is closed for now" },
    RESOURCE_ALREADY_EXISTS: { status: 409, message: "Resource already exists" },
    RELATED_RESOURCE_NOT_FOUND: { status: 400, message: "A referenced resource does not exist" }
  })
  .route({ method: "POST", path: "/", successStatus: 201 })
  .input(createProjectSchema)
  .output(projectSchema)
  .handler(async ({ input, context, errors }) => {
    if (!entorno().ALTA_DE_PROYECTOS) throw errors.PROJECT_CREATION_CLOSED();

    const now = new Date();

    const project = await db
      .insertInto("Project")
      .values({
        id: createId(),
        name: input.name,
        slug: input.slug,
        address: input.address ?? null,
        city: input.city ?? null,
        country: input.country ?? null,
        latitude: input.latitude,
        longitude: input.longitude,
        totalUnits: input.totalUnits,
        estimatedDelivery: input.estimatedDelivery ? new Date(input.estimatedDelivery) : null,
        createdAt: now,
        updatedAt: now
      })
      .returning(columnasDeProyecto())
      .executeTakeFirstOrThrow()
      .catch((err) => relanzarRestriccionComoOrpc(err, errors));

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "CREATE_PROJECT",
      entityType: "Project",
      entityId: project.id
    });

    return project;
  });
const createProjectHandler = new OpenAPIHandler({ createProjectProcedure });

router.post(
  "/",
  authorize({ roles: ["admin"], acceso: "soloRol" }),
  delegarAOrpc(createProjectHandler, PREFIJO_ABSOLUTO, conUsuario)
);

/** Los compradores de un proyecto los ven su developer y el admin; el resto, solo a sí mismo (M2-D1). */
async function miembrosDe(projectId: string, quien: { id: string; role: UserRole }) {
  const filas = await db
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
    )
    .execute();

  return filas.map(({ email, fullName, role, ...miembro }) => ({
    ...miembro,
    user: { id: miembro.userId, email, fullName, role }
  }));
}

const projectByIdProcedure = orpc
  .route({ method: "GET", path: "/{id}" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(projectDetailSchema)
  .handler(async ({ input, context }) => {
    const [project, stages, members] = await Promise.all([
      db
        .selectFrom("Project")
        .select(columnasDeProyecto())
        .where("id", "=", input.id)
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("Stage")
        .selectAll()
        .where("projectId", "=", input.id)
        .orderBy("sequenceOrder", "asc")
        .execute(),
      miembrosDe(input.id, context.user)
    ]);

    return { ...project, stages, members };
  });
const projectByIdHandler = new OpenAPIHandler({ projectByIdProcedure });

router.get(
  "/:id",
  authorize({
    roles: CUALQUIER_ROL,
    acceso: { proyecto: { param: "id" }, membresias: ANY_MEMBERSHIP }
  }),
  delegarAOrpc(projectByIdHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const updateProjectProcedure = orpc
  .errors({
    RESOURCE_ALREADY_EXISTS: { status: 409, message: "Resource already exists" },
    RELATED_RESOURCE_NOT_FOUND: { status: 400, message: "A referenced resource does not exist" }
  })
  .route({ method: "PATCH", path: "/{id}" })
  .input(updateProjectSchema.extend({ id: cuidParamSchema }))
  .output(projectSchema)
  .handler(async ({ input, context, errors }) => {
    const { id, ...body } = input;

    const project = await db
      .updateTable("Project")
      .set({
        ...body,
        estimatedDelivery: body.estimatedDelivery ? new Date(body.estimatedDelivery) : undefined,
        updatedAt: new Date()
      })
      .where("id", "=", id)
      .returning(columnasDeProyecto())
      .executeTakeFirst()
      .catch((err) => relanzarRestriccionComoOrpc(err, errors));
    if (!project) throw new ORPCError("NOT_FOUND", { message: "Project not found" });

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "UPDATE_PROJECT",
      entityType: "Project",
      entityId: project.id
    });

    return project;
  });
const updateProjectHandler = new OpenAPIHandler({ updateProjectProcedure });

router.patch(
  "/:id",
  authorize({ roles: ["admin"], acceso: "soloRol" }),
  delegarAOrpc(updateProjectHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const deleteProjectProcedure = orpc
  .route({ method: "DELETE", path: "/{id}", successStatus: 204 })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.void())
  .handler(async ({ input, context }) => {
    await db.deleteFrom("Project").where("id", "=", input.id).execute();

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "DELETE_PROJECT",
      entityType: "Project",
      entityId: input.id
    });
  });
const deleteProjectHandler = new OpenAPIHandler({ deleteProjectProcedure });

router.delete(
  "/:id",
  authorize({ roles: ["admin"], acceso: "soloRol" }),
  delegarAOrpc(deleteProjectHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const projectMembersProcedure = orpc
  .route({ method: "GET", path: "/{id}/members" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.array(projectMemberWithUserSchema))
  .handler(({ input, context }) => miembrosDe(input.id, context.user));
const projectMembersHandler = new OpenAPIHandler({ projectMembersProcedure });

router.get(
  "/:id/members",
  authorize({
    roles: CUALQUIER_ROL,
    acceso: { proyecto: { param: "id" }, membresias: ANY_MEMBERSHIP }
  }),
  delegarAOrpc(projectMembersHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const addProjectMemberProcedure = orpc
  .errors({
    RESOURCE_ALREADY_EXISTS: { status: 409, message: "Resource already exists" },
    RELATED_RESOURCE_NOT_FOUND: { status: 400, message: "A referenced resource does not exist" }
  })
  .route({ method: "POST", path: "/{id}/members", successStatus: 201 })
  .input(addProjectMemberSchema.extend({ id: cuidParamSchema }))
  .output(projectMemberSchema)
  .handler(async ({ input, context, errors }) => {
    const member = await db
      .insertInto("ProjectMember")
      .values({
        id: createId(),
        userId: input.userId,
        projectId: input.id,
        membershipRole: input.membershipRole,
        createdAt: new Date()
      })
      .returningAll()
      .executeTakeFirstOrThrow()
      .catch((err) => relanzarRestriccionComoOrpc(err, errors));

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "ADD_PROJECT_MEMBER",
      entityType: "ProjectMember",
      entityId: member.id
    });

    return member;
  });
const addProjectMemberHandler = new OpenAPIHandler({ addProjectMemberProcedure });

router.post(
  "/:id/members",
  authorize({ roles: ["admin"], acceso: "soloRol" }),
  delegarAOrpc(addProjectMemberHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const inviteCertifierProcedure = orpc
  .errors({
    CERTIFIER_NOT_ELIGIBLE: { status: 400 },
    ALREADY_MEMBER: { status: 409 },
    INVITATION_ALREADY_PENDING: { status: 409 }
  })
  .route({ method: "POST", path: "/{id}/certifier-invitations", successStatus: 201 })
  .input(inviteCertifierSchema.extend({ id: cuidParamSchema }))
  .output(certifierInvitationSchema)
  .handler(async ({ input, context, errors }) => {
    const [proyecto, certifier, yaMiembro] = await Promise.all([
      db.selectFrom("Project").select("id").where("id", "=", input.id).executeTakeFirst(),
      db
        .selectFrom("User")
        .select(["role", "isActive"])
        .where("id", "=", input.certifierId)
        .executeTakeFirst(),
      db
        .selectFrom("ProjectMember")
        .select("id")
        .where("projectId", "=", input.id)
        .where("userId", "=", input.certifierId)
        .where("membershipRole", "=", "verifier")
        .executeTakeFirst()
    ]);
    if (!proyecto) throw new ORPCError("NOT_FOUND", { message: "Project not found" });
    if (certifier?.role !== "verifier" || !certifier.isActive) {
      throw errors.CERTIFIER_NOT_ELIGIBLE({ message: "User is not an active certifier" });
    }
    if (yaMiembro) {
      throw errors.ALREADY_MEMBER({ message: "Certifier is already a member of this project" });
    }

    const id = createId();
    await db
      .insertInto("CertifierInvitation")
      .values({
        id,
        projectId: input.id,
        certifierId: input.certifierId,
        status: "pending",
        createdById: context.user.id,
        createdAt: new Date()
      })
      .execute()
      .catch((err) =>
        relanzarRestriccionComoOrpc(err, {
          RESOURCE_ALREADY_EXISTS: () =>
            errors.INVITATION_ALREADY_PENDING({
              message: "Certifier already has a pending invitation for this project"
            }),
          RELATED_RESOURCE_NOT_FOUND: () =>
            new ORPCError("NOT_FOUND", { message: "Project or user not found" })
        })
      );

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "INVITE_CERTIFIER",
      entityType: "CertifierInvitation",
      entityId: id,
      metadata: { membershipRole: "verifier" }
    });

    const [invitacion] = await listarInvitacionesACertificar({ id });
    return invitacion!;
  });
const inviteCertifierHandler = new OpenAPIHandler({ inviteCertifierProcedure });

router.post(
  "/:id/certifier-invitations",
  authorize({ roles: ["admin"], acceso: "soloRol" }),
  delegarAOrpc(inviteCertifierHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const projectCertifierInvitationsProcedure = orpc
  .route({ method: "GET", path: "/{id}/certifier-invitations" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.array(certifierInvitationSchema))
  .handler(async ({ input }) => listarInvitacionesACertificar({ projectId: input.id }));
const projectCertifierInvitationsHandler = new OpenAPIHandler({
  projectCertifierInvitationsProcedure
});

router.get(
  "/:id/certifier-invitations",
  authorize({ roles: ["admin"], acceso: "soloRol" }),
  delegarAOrpc(projectCertifierInvitationsHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const projectDocumentsProcedure = os
  .route({ method: "GET", path: "/{id}/documents" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.array(projectDocumentSchema))
  .handler(async ({ input }) => {
    await reconciliarParaLectura({ projectId: input.id });

    const filas = await db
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
      .where("Evidence.projectId", "=", input.id)
      .orderBy("Evidence.uploadedAt", "desc")
      .execute();

    return filas.map((f) => ({
      ...f,
      // OnChainEvent.status es NOT NULL: si el LEFT JOIN trajo txid, trajo status.
      anchorStatus: f.txid ? f.anchorStatus! : ("Pending" as const)
    }));
  });
const projectDocumentsHandler = new OpenAPIHandler({ projectDocumentsProcedure });

router.get(
  "/:id/documents",
  authorize({
    roles: CUALQUIER_ROL,
    acceso: { proyecto: { param: "id" }, membresias: ANY_MEMBERSHIP }
  }),
  delegarAOrpc(projectDocumentsHandler, PREFIJO_ABSOLUTO)
);

const buildingSchematicProcedure = os
  .route({ method: "GET", path: "/{id}/building-schematic" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(z.array(buildingSchematicFloorSchema))
  .handler(async ({ input }) => {
    const unidades = await db
      .selectFrom("Unit")
      .select(["id", "unitReference", "floor", "status"])
      .where("projectId", "=", input.id)
      .orderBy("floor", "desc")
      .execute();

    return [...agrupar(unidades, (u) => u.floor)].map(([floor, units]) => ({
      floor,
      units: units.sort(porReferencia).map((u) => ({ ...u, status: u.status as UnitStatus }))
    }));
  });
const buildingSchematicHandler = new OpenAPIHandler({ buildingSchematicProcedure });

router.get(
  "/:id/building-schematic",
  authorize({
    roles: CUALQUIER_ROL,
    acceso: { proyecto: { param: "id" }, membresias: ["developer", "buyer", "verifier"] }
  }),
  delegarAOrpc(buildingSchematicHandler, PREFIJO_ABSOLUTO)
);

const projectDeveloperProcedure = os
  .route({ method: "GET", path: "/{id}/developer" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(developerProfileSchema)
  .handler(async ({ input }) => {
    const ids = db
      .selectFrom("Project")
      .select("Project.id")
      .where("organizationId", "in", (eb) =>
        eb
          .selectFrom("Project as este")
          .select("este.organizationId")
          .where("este.id", "=", input.id)
      );

    const [organizacion, proyectos, agregadoDe, ventas] = await Promise.all([
      db
        .selectFrom("Organization")
        .innerJoin("Project", "Project.organizationId", "Organization.id")
        .select([
          "Organization.id",
          "Organization.name",
          "Organization.slug",
          "Organization.bio",
          "Organization.foundedYear"
        ])
        .where("Project.id", "=", input.id)
        .executeTakeFirst(),
      ids.clearSelect().select(columnasDeProyecto()).orderBy("createdAt", "desc").execute(),
      agregadosDeProyectos(ids),
      db
        .selectFrom("Unit")
        .select((eb) => [
          eb.fn.countAll<number>().as("unidades"),
          eb.fn.count<number>("investorId").distinct().as("inversores")
        ])
        .where("projectId", "in", ids)
        .where("status", "=", "sold")
        .executeTakeFirstOrThrow()
    ]);

    if (!organizacion) {
      throw new ORPCError("NOT_FOUND", { message: "Project has no developer organization" });
    }

    const conAgregados = proyectos.map((p) => ({ ...p, ...agregadoDe(p.id) }));
    const previousProjects = conAgregados.filter((p) => p.status === "completed");

    return {
      organization: organizacion,
      stats: {
        projectsDelivered: previousProjects.length,
        unitsSold: Number(ventas.unidades),
        investors: Number(ventas.inversores),
        yearsInBusiness: organizacion.foundedYear
          ? Math.max(0, new Date().getUTCFullYear() - organizacion.foundedYear)
          : null
      },
      previousProjects,
      activeProjects: conAgregados.filter((p) => p.status !== "completed")
    };
  });
const projectDeveloperHandler = new OpenAPIHandler({ projectDeveloperProcedure });

router.get(
  "/:id/developer",
  authorize({
    roles: CUALQUIER_ROL,
    acceso: { proyecto: { param: "id" }, membresias: ANY_MEMBERSHIP }
  }),
  delegarAOrpc(projectDeveloperHandler, PREFIJO_ABSOLUTO)
);

export const projectsOrpcRouter = {
  projectListProcedure,
  createProjectProcedure,
  projectByIdProcedure,
  updateProjectProcedure,
  deleteProjectProcedure,
  projectMembersProcedure,
  addProjectMemberProcedure,
  inviteCertifierProcedure,
  projectCertifierInvitationsProcedure,
  projectDocumentsProcedure,
  buildingSchematicProcedure,
  projectDeveloperProcedure
};

export default router;
