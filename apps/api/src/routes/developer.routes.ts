import {
  anchorDocumentSchema,
  auditLogEntrySchema,
  auditLogQuerySchema,
  avanceDeEtapas,
  type ConfiguracionDeEtapa,
  createDeveloperProjectSchema,
  cuidParamSchema,
  DEFAULT_STAGE_CATALOG,
  developerDocumentListQuerySchema,
  developerDocumentSchema,
  developerKpisSchema,
  developerProgressItemSchema,
  developerProjectCreateResultSchema,
  developerProjectDetailSchema,
  developerProjectListItemSchema,
  elOperadorPuedeFirmar,
  estadoDelProyecto,
  geocodeQuerySchema,
  geocodeResultSchema,
  INITIAL_STAGE_STATE,
  onChainEventSchema,
  paginatedResponseSchema,
  politicaDeLaEtapa
} from "@plataforma/shared";
import { Router } from "express";
import { z } from "zod";
import { createId } from "../db/id.js";
import type { Database, OnChainEventRow, ProjectRow, StageRow, UserRole } from "../db/types.js";
import { anclarEvidenciaUnaVez } from "../domain/anchoring.js";
import { agregadosDeProyectos } from "../domain/project-aggregates.js";
import { reconciliarParaLectura } from "../domain/reconcile.js";
import { anchorEvent } from "../domain/stage-transition.js";
import { anchorPortListo } from "../lib/anchor.js";
import { db, enLote } from "../lib/db.js";
import { geocodificador } from "../lib/geocode.js";
import type { ExpressionBuilder } from "../lib/kysely.js";
import { conUsuario, delegarAOrpc, OpenAPIHandler, os } from "../lib/orpc.js";
import { auditScope, authenticate, authorize, projectScope } from "../middlewares/auth.js";
import { paramValidator } from "../middlewares/validate-params.js";
import { entorno } from "../platform/config.js";
import { entraEnLaCuota } from "../platform/cuota-de-anclajes.js";
import { columnasDeProyecto } from "../platform/estado-del-proyecto.js";
import { idempotente } from "../platform/idempotencia.js";
import { writeAuditLog } from "../utils/audit.js";
import { proyectosVisibles, relanzarRestriccionComoOrpc } from "./_shared.js";

const PREFIJO_ABSOLUTO = "/api/v1/developer";

export type DeveloperContext = { user: { id: string; role: UserRole } };
const orpc = os.$context<DeveloperContext>();

const router = Router();

router.param("id", paramValidator(cuidParamSchema));

router.use(authenticate);

function misProyectos(userId: string, role: "admin" | "developer") {
  return db
    .selectFrom("Project")
    .select(columnasDeProyecto())
    .where((eb) => projectScope(eb, role, userId, ["developer"]));
}

const projectsProcedure = orpc
  .route({ method: "GET", path: "/projects" })
  .output(z.array(developerProjectListItemSchema))
  .handler(async ({ context }) => {
    const proyectos = await misProyectos(
      context.user.id,
      context.user.role as "admin" | "developer"
    )
      .orderBy("createdAt", "desc")
      .execute();

    const ids = proyectos.map((p) => p.id);
    const agregados = await agregadosDeProyectos(ids);

    return proyectos.map((proyecto) => {
      const { sizeMinM2: _min, sizeMaxM2: _max, ...resto } = agregados.get(proyecto.id)!;
      return { ...proyecto, ...resto };
    });
  });
const projectsHandler = new OpenAPIHandler({ projectsProcedure });

router.get(
  "/projects",
  authorize({ roles: ["admin", "developer"], acceso: { scopeEnQuery: "projectScope(developer)" } }),
  delegarAOrpc(projectsHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const projectByIdProcedure = os
  .route({ method: "GET", path: "/projects/{id}" })
  .input(z.strictObject({ id: cuidParamSchema }))
  .output(developerProjectDetailSchema)
  .handler(async ({ input }) => {
    const proyecto = await db
      .selectFrom("Project")
      .select(columnasDeProyecto())
      .where("id", "=", input.id)
      .executeTakeFirstOrThrow();

    const stages = await db
      .selectFrom("Stage")
      .selectAll()
      .where("projectId", "=", proyecto.id)
      .orderBy("sequenceOrder", "asc")
      .execute();

    const evidencia = await db
      .selectFrom("Evidence")
      .select((eb) => eb.fn.countAll<number>().as("total"))
      .where("projectId", "=", proyecto.id)
      .executeTakeFirstOrThrow();

    return {
      ...proyecto,
      stages,
      evidenceCount: Number(evidencia.total)
    };
  });
const projectByIdHandler = new OpenAPIHandler({ projectByIdProcedure });

router.get(
  "/projects/:id",
  authorize({
    roles: ["admin", "developer"],
    acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
  }),
  delegarAOrpc(projectByIdHandler, PREFIJO_ABSOLUTO)
);

type Fila = Record<string, unknown>;

const columnas = <T extends Fila>(fila: T) => Object.keys(fila) as never[];

const valores = (eb: ExpressionBuilder<Database, never>, fila: Fila) =>
  Object.entries(fila).map(([columna, valor]) => eb.val(valor).as(columna));

// `INSERT … SELECT … FROM Project WHERE id = ?`: la fila entra solo si el proyecto del lote entró.
const siEntroElProyecto = (projectId: string, fila: Fila) =>
  db
    .selectFrom("Project")
    .select((eb) => valores(eb as never, fila))
    .where("Project.id", "=", projectId) as never;

/** Lo que una etapa configura además del peso: si no dice nada, nace con el operador y sin plazo. */
const configuraFirmas = (c: ConfiguracionDeEtapa) =>
  c.start !== undefined ||
  c.review !== undefined ||
  c.fallback !== undefined ||
  c.deadline !== undefined;

/**
 * Por qué la política pedida no se puede aplicar, o `null` si se puede (D-112). Sin hilos v2 no hay
 * dónde ponerla; con ellos, el operador tiene que poder mover el hilo solo (piloto con admin), o el
 * hilo nace trabado para siempre.
 */
async function politicaInaplicable(
  configuradas: readonly ConfiguracionDeEtapa[]
): Promise<string | null> {
  const conFirmas = configuradas.filter(configuraFirmas);
  if (conFirmas.length === 0) return null;
  if (!entorno().HILOS_V2) return "Signers and deadlines need v2 threads, which are off here";
  const operador = (await anchorPortListo()).operatorKeyHash;
  if (operador === null) return "Anchoring is disabled: the signers cannot be checked";
  const trabada = conFirmas.some(
    (c) =>
      !elOperadorPuedeFirmar(
        politicaDeLaEtapa(c, operador, {
          weightBps: c.weightBps,
          deadline: c.deadline ? Date.parse(c.deadline) : 0
        }),
        operador
      )
  );
  return trabada
    ? "The operator cannot sign every transition of a stage, not even through the fallback"
    : null;
}

const createProjectProcedure = orpc
  .errors({
    RESOURCE_ALREADY_EXISTS: { status: 409, message: "Resource already exists" },
    STAGE_POLICY_INVALID: { status: 400, message: "The stage policy cannot be applied" },
    RELATED_RESOURCE_NOT_FOUND: { status: 400, message: "A referenced resource does not exist" },
    ANCHOR_QUOTA_EXCEEDED: {
      status: 429,
      message: "Daily anchoring quota exceeded",
      data: z.strictObject({ quota: z.number().int().positive() })
    }
  })
  .route({ method: "POST", path: "/projects", successStatus: 201 })
  .input(createDeveloperProjectSchema)
  .output(developerProjectCreateResultSchema)
  .handler(async ({ input, context, errors }) => {
    const inaplicable = await politicaInaplicable(input.stages ?? []);
    if (inaplicable) throw errors.STAGE_POLICY_INVALID({ message: inaplicable });

    const ahora = new Date();
    const projectId = createId();

    const proyecto = {
      id: projectId,
      name: input.name,
      slug: input.slug,
      address: input.address ?? null,
      city: input.city ?? null,
      country: input.country ?? null,
      latitude: input.latitude,
      longitude: input.longitude,
      totalUnits: input.totalUnits ?? 0,
      estimatedDelivery: input.estimatedDelivery ? new Date(input.estimatedDelivery) : null,
      createdAt: ahora,
      updatedAt: ahora
    };
    const etapas = DEFAULT_STAGE_CATALOG.map((etapa, i) => ({
      id: createId(),
      projectId,
      name: etapa.name,
      sequenceOrder: etapa.sequenceOrder,
      state: INITIAL_STAGE_STATE,
      validationCritical: 1 as const,
      weightBps: input.stages?.[i]?.weightBps ?? etapa.weightBps,
      createdAt: ahora,
      updatedAt: ahora
    }));
    // Con hilos v2, cada etapa nace con su política: la fila es lo que hace v2 a su hilo (D-112).
    const politicas = entorno().HILOS_V2
      ? etapas.map((etapa, i) => {
          const { start, review, fallback, deadline } = input.stages?.[i] ?? {};
          return {
            stageId: etapa.id,
            signers: JSON.stringify({ start, review, fallback }),
            deadline: deadline ? Date.parse(deadline) : 0,
            createdAt: ahora
          };
        })
      : [];
    const eventos = etapas.map((etapa) => ({
      id: createId(),
      projectId,
      stageId: etapa.id,
      eventIndex: 0,
      eventType: "STAGE_CREATED" as const,
      fromState: null,
      toState: etapa.state,
      status: "Pending" as const,
      createdAt: ahora,
      updatedAt: ahora
    }));

    // La primera sentencia es el reclamo: el proyecto entra solo si caben sus anclajes en la cuota
    // (R4), y todo lo demás del lote entra solo si el proyecto entró. Los eventos van en el mismo lote
    // que sus etapas, así un alta en paralelo los cuenta aunque todavía no se hayan anclado.
    const [creados, , ...resto] = await enLote(
      db
        .insertInto("Project")
        .columns(columnas(proyecto))
        .expression(
          db
            .selectNoFrom((eb) => valores(eb, proyecto))
            .where((eb) => entraEnLaCuota(eb, context.user.id, eventos.length, ahora))
        )
        .returningAll(),
      db
        .insertInto("ProjectMember")
        .columns(["id", "userId", "projectId", "membershipRole", "createdAt"])
        .expression(
          siEntroElProyecto(projectId, {
            id: createId(),
            userId: context.user.id,
            projectId,
            membershipRole: "developer",
            createdAt: ahora
          })
        ),
      ...etapas.map((etapa) =>
        db
          .insertInto("Stage")
          .columns(columnas(etapa))
          .expression(siEntroElProyecto(projectId, etapa))
          .returningAll()
      ),
      ...eventos.map((evento) =>
        db
          .insertInto("OnChainEvent")
          .columns(columnas(evento))
          .expression(siEntroElProyecto(projectId, evento))
          .returningAll()
      ),
      ...politicas.map((politica) =>
        db
          .insertInto("StagePolicy")
          .columns(columnas(politica))
          .expression(siEntroElProyecto(projectId, politica))
      )
    ).catch((err) => relanzarRestriccionComoOrpc(err, errors));

    const [creado] = creados as ProjectRow[];
    if (!creado) {
      throw errors.ANCHOR_QUOTA_EXCEEDED({
        message: "Daily anchoring quota exceeded",
        data: { quota: entorno().ANCHOR_DAILY_QUOTA }
      });
    }
    const filas = resto as unknown as [StageRow][] | [OnChainEventRow][];
    const stages = (filas.slice(0, etapas.length) as [StageRow][]).map(([fila]) => fila);
    const pendientes = (filas.slice(etapas.length) as [OnChainEventRow][]).map(([fila]) => fila);

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "CREATE_PROJECT",
      entityType: "Project",
      entityId: creado.id
    });

    const anclajes: OnChainEventRow[] = [];
    for (const [i, stage] of stages.entries()) {
      anclajes.push(await anchorEvent(pendientes[i]!, stage, null));
    }

    return {
      ...creado,
      status: estadoDelProyecto(stages.map((stage) => stage.state)),
      stages: stages.map((stage, i) => ({ ...stage, anchor: anclajes[i]! }))
    };
  });
const createProjectHandler = new OpenAPIHandler({ createProjectProcedure });

router.post(
  "/projects",
  authorize({ roles: ["admin", "developer"], acceso: "soloRol" }),
  idempotente,
  delegarAOrpc(createProjectHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const progressProcedure = orpc
  .route({ method: "GET", path: "/progress" })
  .output(z.array(developerProgressItemSchema))
  .handler(async ({ context }) => {
    const ids = (
      await misProyectos(context.user.id, context.user.role as "admin" | "developer").execute()
    ).map((p) => p.id);

    if (ids.length === 0) return [];

    return db
      .selectFrom("Stage")
      .innerJoin("Project", "Project.id", "Stage.projectId")
      .select([
        "Stage.id as stageId",
        "Stage.name as stageName",
        "Stage.sequenceOrder as sequenceOrder",
        "Stage.state as state",
        "Stage.weightBps as weightBps",
        "Stage.certifiedAt as certifiedAt",
        "Project.id as projectId",
        "Project.name as projectName",
        "Project.estimatedDelivery as estimatedDelivery"
      ])
      .where("Stage.projectId", "in", ids)
      .orderBy("Project.name", "asc")
      .orderBy("Stage.sequenceOrder", "asc")
      .execute();
  });
const progressHandler = new OpenAPIHandler({ progressProcedure });

router.get(
  "/progress",
  authorize({ roles: ["admin", "developer"], acceso: { scopeEnQuery: "projectScope(developer)" } }),
  delegarAOrpc(progressHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const documentsProcedure = orpc
  .route({ method: "GET", path: "/documents" })
  .input(developerDocumentListQuerySchema)
  .output(z.array(developerDocumentSchema))
  .handler(async ({ input, context }) => {
    const ids = (
      await misProyectos(context.user.id, context.user.role as "admin" | "developer").execute()
    ).map((p) => p.id);

    if (ids.length === 0) return [];

    let query = db
      .selectFrom("Evidence")
      .leftJoin("OnChainEvent", "OnChainEvent.evidenceId", "Evidence.id")
      .select([
        "Evidence.id as id",
        "Evidence.originalFilename as filename",
        "Evidence.category as category",
        "Evidence.authoritative as authoritative",
        "Evidence.sha256Hash as sha256Hash",
        "Evidence.uploadedAt as uploadedAt",
        "OnChainEvent.txid as txid",
        "OnChainEvent.status as anchorStatus"
      ])
      .where("Evidence.projectId", "in", ids);

    if (input.status === "anchored") {
      query = query.where("OnChainEvent.txid", "is not", null);
    } else if (input.status === "pending") {
      query = query.where("OnChainEvent.txid", "is", null);
    }

    return query.orderBy("Evidence.uploadedAt", "desc").execute();
  });
const documentsHandler = new OpenAPIHandler({ documentsProcedure });

router.get(
  "/documents",
  authorize({ roles: ["admin", "developer"], acceso: { scopeEnQuery: "projectScope(developer)" } }),
  delegarAOrpc(documentsHandler, PREFIJO_ABSOLUTO, conUsuario)
);

async function conTxidDeLaTransicion<
  T extends { entityType: string; entityId: string; metadataJson: string | null; createdAt: Date }
>(items: T[]): Promise<T[]> {
  const sinTxid = new Map<T, { to: string; [k: string]: unknown }>();
  for (const item of items) {
    if (item.entityType !== "Stage" || !item.metadataJson) continue;
    const meta = JSON.parse(item.metadataJson) as { to?: string; txid?: string | null };
    if (meta.to && !meta.txid) sinTxid.set(item, { ...meta, to: meta.to });
  }
  if (sinTxid.size === 0) return items;

  const eventos = await db
    .selectFrom("OnChainEvent")
    .select(["stageId", "toState", "txid", "createdAt"])
    .where("eventType", "=", "STAGE_TRANSITION")
    .where("txid", "is not", null)
    .where("stageId", "in", [...new Set([...sinTxid.keys()].map((i) => i.entityId))])
    .orderBy("createdAt", "desc")
    .execute();

  return items.map((item) => {
    const meta = sinTxid.get(item);
    if (!meta) return item;
    const evento = eventos.find(
      (e) =>
        e.stageId === item.entityId &&
        e.toState === meta.to &&
        new Date(e.createdAt).getTime() <= new Date(item.createdAt).getTime()
    );
    return evento
      ? { ...item, metadataJson: JSON.stringify({ ...meta, txid: evento.txid }) }
      : item;
  });
}

const auditLogProcedure = orpc
  .route({ method: "GET", path: "/audit-log" })
  .input(auditLogQuerySchema)
  .output(paginatedResponseSchema(auditLogEntrySchema))
  .handler(async ({ input, context }) => {
    let query = db
      .selectFrom("AuditLog")
      .leftJoin("User", "User.id", "AuditLog.actorUserId")
      .where((eb) => auditScope(eb, context.user.role, context.user.id, ["developer"]))
      .select([
        "AuditLog.id as id",
        "AuditLog.action as action",
        "AuditLog.entityType as entityType",
        "AuditLog.entityId as entityId",
        "AuditLog.metadataJson as metadataJson",
        "AuditLog.createdAt as createdAt",
        "User.fullName as actorName",
        "User.role as actorRole"
      ])
      .orderBy("AuditLog.createdAt", "desc")
      .limit(input.limit);

    if (input.category) {
      query = query.where("AuditLog.entityType", "=", input.category);
    }
    if (input.cursor) {
      query = query.where("AuditLog.createdAt", "<", new Date(input.cursor));
    }

    const items = await conTxidDeLaTransicion(await query.execute());
    const ultima = items.at(-1);

    return {
      items,
      nextCursor: ultima ? new Date(ultima.createdAt).toISOString() : null
    };
  });
const auditLogHandler = new OpenAPIHandler({ auditLogProcedure });

router.get(
  "/audit-log",
  authorize({
    roles: ["admin", "developer"],
    acceso: { scopeEnQuery: "auditScope(developer)" }
  }),
  delegarAOrpc(auditLogHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const anchorDocumentProcedure = orpc
  .route({
    method: "POST",
    path: "/documents",
    outputStructure: "detailed",
    successStatus: 201
  })
  .input(anchorDocumentSchema)
  .output(
    z.union([
      z.strictObject({ status: z.literal(200), body: onChainEventSchema }),
      z.strictObject({ status: z.literal(201), body: onChainEventSchema })
    ])
  )
  .handler(async ({ input, context }) => {
    const documento = await db
      .selectFrom("Evidence")
      .select(["id", "projectId", "stageId", "sha256Hash"])
      .where("id", "=", input.evidenceId)
      .executeTakeFirstOrThrow();

    await reconciliarParaLectura({ evidenceId: documento.id });

    const { evento: anchor, nuevo } = await anclarEvidenciaUnaVez({
      projectId: documento.projectId,
      stageId: documento.stageId,
      evidenceId: documento.id,
      eventType: "DOCUMENT_ANCHOR",
      commitment: documento.sha256Hash,
      reference: documento.id
    });

    if (!nuevo) return { status: 200 as const, body: anchor };

    await writeAuditLog({
      actorUserId: context.user.id,
      action: "ANCHOR_DOCUMENT",
      entityType: "Evidence",
      entityId: documento.id,
      metadata: { txid: anchor.txid, status: anchor.status }
    });

    return { status: 201 as const, body: anchor };
  });
const anchorDocumentHandler = new OpenAPIHandler({ anchorDocumentProcedure });

router.post(
  "/documents",
  authorize({
    roles: ["admin", "developer"],
    acceso: {
      proyecto: { via: "Evidence", param: "evidenceId", en: "body", nombre: "Document" },
      membresias: ["developer"]
    }
  }),
  delegarAOrpc(anchorDocumentHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const kpisProcedure = orpc
  .route({ method: "GET", path: "/kpis" })
  .output(developerKpisSchema)
  .handler(async ({ context }) => {
    const ids = (await proyectosVisibles(context.user.id, context.user.role).execute()).map(
      (p) => p.id
    );

    if (ids.length === 0) {
      return {
        activeProjects: 0,
        totalUnits: 0,
        capitalRaisedMinorUnits: 0,
        averageProgress: 0,
        verifiedDocuments: 0
      };
    }

    const stages = await db
      .selectFrom("Stage")
      .select(["state", "weightBps"])
      .where("projectId", "in", ids)
      .execute();

    await reconciliarParaLectura({ projectIds: ids });

    const anclados = await db
      .selectFrom("OnChainEvent")
      .select((eb) => eb.fn.countAll<number>().as("total"))
      .where("projectId", "in", ids)
      .where("eventType", "=", "EVIDENCE_ANCHOR")
      .where("status", "=", "Confirmed")
      .executeTakeFirstOrThrow();

    const unidades = await db
      .selectFrom("Unit")
      .select((eb) => eb.fn.countAll<number>().as("total"))
      .where("projectId", "in", ids)
      .executeTakeFirstOrThrow();

    const contratos = await db
      .selectFrom("Contract")
      .innerJoin("Unit", "Unit.id", "Contract.unitId")
      .select((eb) => eb.fn.sum<number>("Contract.totalMinorUnits").as("total"))
      .where("Unit.projectId", "in", ids)
      .executeTakeFirst();

    return {
      activeProjects: ids.length,
      totalUnits: Number(unidades.total),
      capitalRaisedMinorUnits: Number(contratos?.total ?? 0),
      averageProgress: avanceDeEtapas(stages),
      verifiedDocuments: Number(anclados.total)
    };
  });
const kpisHandler = new OpenAPIHandler({ kpisProcedure });

router.get(
  "/kpis",
  authorize({
    roles: ["admin", "developer"],
    acceso: { scopeEnQuery: "projectScope(cualquier membresía)" }
  }),
  delegarAOrpc(kpisHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const geocodeProcedure = orpc
  .errors({
    GEOCODER_UNAVAILABLE: { status: 503, message: "The geocoding service is not available" }
  })
  .route({ method: "GET", path: "/geocode" })
  .input(geocodeQuerySchema)
  .output(geocodeResultSchema)
  .handler(({ input, errors }) =>
    geocodificador.buscar(input.q).catch(() => {
      throw errors.GEOCODER_UNAVAILABLE();
    })
  );
const geocodeHandler = new OpenAPIHandler({ geocodeProcedure });

router.get(
  "/geocode",
  authorize({ roles: ["admin", "developer"], acceso: "soloRol" }),
  delegarAOrpc(geocodeHandler, PREFIJO_ABSOLUTO, conUsuario)
);

export const developerOrpcRouter = {
  projectsProcedure,
  projectByIdProcedure,
  createProjectProcedure,
  progressProcedure,
  documentsProcedure,
  auditLogProcedure,
  anchorDocumentProcedure,
  kpisProcedure,
  geocodeProcedure
};

export default router;
