import type { Esquemas } from "@plataforma/shared/http-api";
import type { Database } from "../../db/types.js";
import { anclajeDeLaEvidencia } from "../../domain/anchoring.js";
import { type ExpressionBuilder, sql } from "../../lib/kysely.js";
import type { Ejecutor } from "../../platform/audit.js";
import { entraEnLaCuota } from "../../platform/cuota-de-anclajes.js";
import { columnasDeProyecto } from "../../platform/estado-del-proyecto.js";
import type { proyectosDe } from "../../routes/_shared.js";
import type { FilasDelAlta } from "./rules.js";

type Suyos = ReturnType<typeof proyectosDe>;

export const enLista = (suyos: Suyos) =>
  suyos.clearSelect().select(columnasDeProyecto()).orderBy("createdAt", "desc").execute();

/** El proyecto, sus etapas y cuánta evidencia tiene. La guarda ya probó que existe. */
export async function detalle(e: Ejecutor, id: string) {
  const [proyecto, stages, evidencia] = await Promise.all([
    e
      .selectFrom("Project")
      .select(columnasDeProyecto())
      .where("id", "=", id)
      .executeTakeFirstOrThrow(),
    e
      .selectFrom("Stage")
      .selectAll()
      .where("projectId", "=", id)
      .orderBy("sequenceOrder", "asc")
      .execute(),
    e
      .selectFrom("Evidence")
      .select((eb) => eb.fn.countAll<number>().as("total"))
      .where("projectId", "=", id)
      .executeTakeFirstOrThrow()
  ]);
  return { ...proyecto, stages, evidenceCount: Number(evidencia.total) };
}

type Fila = Record<string, unknown>;

const columnas = (fila: Fila) => Object.keys(fila) as never[];

const valores = (eb: ExpressionBuilder<Database, never>, fila: Fila) =>
  Object.entries(fila).map(([columna, valor]) => eb.val(valor).as(columna));

// `INSERT … SELECT … FROM Project WHERE id = ?`: la fila entra solo si el proyecto del lote entró.
const siEntroElProyecto = (e: Ejecutor, projectId: string, fila: Fila) =>
  e
    .selectFrom("Project")
    .select((eb) => valores(eb as never, fila))
    .where("Project.id", "=", projectId) as never;

/**
 * El reclamo del alta: el proyecto entra solo si caben sus anclajes en la cuota (R4), y todo lo demás
 * del lote entra solo si el proyecto entró.
 */
export const reclamarElAlta = (e: Ejecutor, { proyecto, eventos }: FilasDelAlta, actorId: string) =>
  e
    .insertInto("Project")
    .columns(columnas(proyecto))
    .expression(
      e
        .selectNoFrom((eb) => valores(eb, proyecto))
        .where((eb) => entraEnLaCuota(eb, actorId, eventos.length, proyecto.createdAt))
    )
    .returningAll();

export const insertarMiembro = (e: Ejecutor, { proyecto, miembro }: FilasDelAlta) =>
  e
    .insertInto("ProjectMember")
    .columns(columnas(miembro))
    .expression(siEntroElProyecto(e, proyecto.id, miembro));

export const insertarEtapas = (e: Ejecutor, { proyecto, etapas }: FilasDelAlta) =>
  etapas.map((etapa) =>
    e
      .insertInto("Stage")
      .columns(columnas(etapa))
      .expression(siEntroElProyecto(e, proyecto.id, etapa))
      .returningAll()
  );

// Los eventos van en el lote de sus etapas: un alta en paralelo los cuenta aunque no estén anclados.
export const insertarEventos = (e: Ejecutor, { proyecto, eventos }: FilasDelAlta) =>
  eventos.map((evento) =>
    e
      .insertInto("OnChainEvent")
      .columns(columnas(evento))
      .expression(siEntroElProyecto(e, proyecto.id, evento))
      .returningAll()
  );

export const insertarPoliticas = (e: Ejecutor, { proyecto, politicas }: FilasDelAlta) =>
  politicas.map((politica) =>
    e
      .insertInto("StagePolicy")
      .columns(columnas(politica))
      .expression(siEntroElProyecto(e, proyecto.id, politica))
  );

export const avance = (e: Ejecutor, suyos: Suyos, userId: string) =>
  e
    .selectFrom("Stage")
    .innerJoin("Project", "Project.id", "Stage.projectId")
    .leftJoin("StagePolicy", "StagePolicy.stageId", "Stage.id")
    .select([
      "Stage.id as stageId",
      "Stage.name as stageName",
      "Stage.sequenceOrder as sequenceOrder",
      "Stage.state as state",
      "Stage.weightBps as weightBps",
      "StagePolicy.signers as signers",
      "StagePolicy.deadline as deadline",
      "Stage.certifiedAt as certifiedAt",
      "Project.id as projectId",
      "Project.name as projectName",
      "Project.estimatedDelivery as estimatedDelivery",
      // La nota vive en el registro de auditoría: vale la de la última vez que se observó.
      sql<string | null>`case when "Stage"."state" = 'Observed' then (
        select json_extract("a"."metadataJson", '$.note') from "AuditLog" as "a"
        where "a"."entityId" = "Stage"."id" and json_extract("a"."metadataJson", '$.to') = 'Observed'
        order by "a"."createdAt" desc, "a".rowid desc limit 1
      ) end`.as("observationNote"),
      sql<string>`(
        select json_group_array("n"."id") from "Notification" as "n"
        where "n"."userId" = ${userId} and "n"."readAt" is null
          and json_extract("n"."paramsJson", '$.stageId') = "Stage"."id"
      )`.as("noticeIds")
    ])
    .where("Stage.projectId", "in", suyos)
    .orderBy("Project.name", "asc")
    .orderBy("Stage.sequenceOrder", "asc")
    .execute();

export const documentos = (
  e: Ejecutor,
  suyos: Suyos,
  status: (typeof Esquemas.FiltroDeDocumentos.Type)["status"]
) =>
  e
    .selectFrom("Evidence")
    .leftJoin("OnChainEvent", (join) =>
      join.on("OnChainEvent.id", "=", anclajeDeLaEvidencia(sql.ref("Evidence.id")))
    )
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
    .where("Evidence.projectId", "in", suyos)
    .$if(status !== undefined, (qb) =>
      qb.where("OnChainEvent.txid", status === "anchored" ? "is not" : "is", null)
    )
    .orderBy("Evidence.uploadedAt", "desc")
    .execute();

/** La guarda ya lo cargó para saber de qué proyecto es. */
export const documento = (e: Ejecutor, id: string) =>
  e
    .selectFrom("Evidence")
    .select(["id", "projectId", "stageId", "sha256Hash"])
    .where("id", "=", id)
    .executeTakeFirstOrThrow();

export async function totales(e: Ejecutor, suyos: Suyos) {
  const [proyectos, etapas, unidades, contratos] = await Promise.all([
    suyos.execute(),
    e.selectFrom("Stage").select(["state", "weightBps"]).where("projectId", "in", suyos).execute(),
    e
      .selectFrom("Unit")
      .select((eb) => eb.fn.countAll<number>().as("total"))
      .where("projectId", "in", suyos)
      .executeTakeFirstOrThrow(),
    e
      .selectFrom("Contract")
      .innerJoin("Unit", "Unit.id", "Contract.unitId")
      .select((eb) => eb.fn.sum<number | null>("Contract.totalMinorUnits").as("total"))
      .where("Unit.projectId", "in", suyos)
      .executeTakeFirstOrThrow()
  ]);
  return { proyectos, etapas, unidades, contratos };
}

export const evidenciaConfirmada = (e: Ejecutor, suyos: Suyos) =>
  e
    .selectFrom("OnChainEvent")
    .select((eb) => eb.fn.countAll<number>().as("total"))
    .where("projectId", "in", suyos)
    .where("eventType", "=", "EVIDENCE_ANCHOR")
    .where("status", "=", "Confirmed")
    .executeTakeFirstOrThrow();

export const portadaDe = (e: Ejecutor, projectId: string) =>
  e
    .selectFrom("ProjectCover")
    .select(["storageRef", "mimeType"])
    .where("projectId", "=", projectId)
    .executeTakeFirst();

export function ponerPortada(
  e: Ejecutor,
  projectId: string,
  portada: {
    storageRef: string;
    mimeType: string;
    sizeBytes: number;
    uploadedById: string;
    updatedAt: Date;
  }
) {
  return e
    .insertInto("ProjectCover")
    .values({ projectId, ...portada })
    .onConflict((oc) => oc.column("projectId").doUpdateSet(portada));
}

export const marcarPortada = (e: Ejecutor, projectId: string, ahora: Date) =>
  e
    .updateTable("Project")
    .set({ coverUpdatedAt: ahora, updatedAt: ahora })
    .where("id", "=", projectId);
