import type { Database } from "../../db/types.js";
import { anclajeDeLaEvidencia } from "../../domain/anchoring.js";
import { type ExpressionBuilder, type Insertable, sql, type Updateable } from "../../lib/kysely.js";
import type { Ejecutor } from "../../platform/audit.js";
import { columnasDeProyecto } from "../../platform/estado-del-proyecto.js";
import { EVIDENCE_SAFE_COLUMNS } from "../../routes/_shared.js";

/** La evidencia con su proyecto, su etapa y quien la subió, en un solo viaje. */
export async function detalle(e: Ejecutor, id: string) {
  const suya = e.selectFrom("Evidence").where("Evidence.id", "=", id);
  const [evidencia, project, stage, uploadedBy] = await Promise.all([
    suya.select(EVIDENCE_SAFE_COLUMNS).executeTakeFirstOrThrow(),
    e
      .selectFrom("Project")
      .select(columnasDeProyecto())
      .where("id", "in", suya.select("Evidence.projectId"))
      .executeTakeFirstOrThrow(),
    e
      .selectFrom("Stage")
      .selectAll()
      .where("id", "in", suya.select("Evidence.stageId"))
      .executeTakeFirst(),
    e
      .selectFrom("User")
      .select(["id", "email", "fullName"])
      .where("id", "in", suya.select("Evidence.uploadedById"))
      .executeTakeFirstOrThrow()
  ]);
  return { ...evidencia, project, stage: stage ?? null, uploadedBy };
}

/** La fila entera, con su `storagePath`: no sale al cliente. La guarda ya probó que existe. */
export const guardada = (e: Ejecutor, id: string) =>
  e.selectFrom("Evidence").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

export const etapaDelProyecto = (e: Ejecutor, stageId: string, projectId: string) =>
  e
    .selectFrom("Stage")
    .selectAll()
    .where("id", "=", stageId)
    .where("projectId", "=", projectId)
    .executeTakeFirst();

export const actualizar = (e: Ejecutor, id: string, cambio: Updateable<Database["Evidence"]>) =>
  e.updateTable("Evidence").set(cambio).where("id", "=", id).returning(EVIDENCE_SAFE_COLUMNS);

/** Dónde está guardada, y si ya entró a la cadena de prueba: anclada, o en un paquete. */
export async function paraBorrar(e: Ejecutor, id: string) {
  const [evidencia, anclaje, enPaquete] = await Promise.all([
    e.selectFrom("Evidence").select("storagePath").where("id", "=", id).executeTakeFirst(),
    e.selectFrom("OnChainEvent").select("id").where("evidenceId", "=", id).executeTakeFirst(),
    e
      .selectFrom("EvidenceBundleItem")
      .select("bundleId")
      .where("evidenceId", "=", id)
      .executeTakeFirst()
  ]);
  return evidencia && { ...evidencia, enLaCadena: Boolean(anclaje || enPaquete) };
}

export const borrar = (e: Ejecutor, id: string) => e.deleteFrom("Evidence").where("id", "=", id);

/** El paquete con sus hojas. La guarda ya probó que existe. */
export async function paquete(e: Ejecutor, bundleId: string) {
  const [hojas, fila] = await Promise.all([
    e
      .selectFrom("EvidenceBundleItem")
      .select(["sha256Hash", "evidenceId"])
      .where("bundleId", "=", bundleId)
      .execute(),
    e
      .selectFrom("EvidenceBundle")
      .select(["commitmentHash", "projectId"])
      .where("id", "=", bundleId)
      .executeTakeFirstOrThrow()
  ]);
  return { ...fila, hojas };
}

export const anclajeEnElPaquete = (e: Ejecutor, evidenceId: string, bundleId: string) =>
  e
    .selectFrom("Evidence")
    .leftJoin("OnChainEvent", (join) =>
      join.on("OnChainEvent.id", "=", anclajeDeLaEvidencia(sql.ref("Evidence.id"), bundleId))
    )
    .select([
      "Evidence.uploadedById as signerUserId",
      "OnChainEvent.status as anchorStatus",
      "OnChainEvent.txid as txid",
      "OnChainEvent.blockTimestamp as blockTimestamp"
    ])
    .where("Evidence.id", "=", evidenceId)
    .executeTakeFirstOrThrow();

export async function archivosDelPaquete(e: Ejecutor, bundleId: string) {
  const [fila, files] = await Promise.all([
    e
      .selectFrom("EvidenceBundle")
      .select(["id", "commitmentHash"])
      .where("id", "=", bundleId)
      .executeTakeFirstOrThrow(),
    e
      .selectFrom("EvidenceBundleItem")
      .leftJoin("Evidence", "Evidence.id", "EvidenceBundleItem.evidenceId")
      .select([
        "EvidenceBundleItem.evidenceId as evidenceId",
        "EvidenceBundleItem.sha256Hash as sha256Hash",
        "Evidence.originalFilename as filename"
      ])
      .where("EvidenceBundleItem.bundleId", "=", bundleId)
      .execute()
  ]);
  return { bundleId: fila.id, merkleRoot: fila.commitmentHash, files };
}

export const hashesDeLaEtapa = (e: Ejecutor, stageId: string, hashes: readonly string[]) =>
  e
    .selectFrom("Evidence")
    .select("sha256Hash")
    .where("stageId", "=", stageId)
    .where("sha256Hash", "in", hashes)
    .execute();

const sigueAbierta = (stageId: string) => (eb: ExpressionBuilder<Database, never>) =>
  eb.exists(
    eb
      .selectFrom("Stage")
      .select("Stage.id")
      .where("Stage.id", "=", stageId)
      .where("Stage.state", "!=", "Completed")
  );

/** Un INSERT que entra solo si la etapa sigue abierta: el chequeo y la escritura son la misma sentencia. */
function insertarSiSigueAbierta<T extends "Evidence" | "EvidenceSignature">(
  e: Ejecutor,
  tabla: T,
  stageId: string,
  fila: Insertable<Database[T]>
) {
  const columnas = Object.keys(fila) as (keyof typeof fila & string)[];
  return e
    .insertInto(tabla)
    .columns(columnas as never)
    .expression(
      e
        .selectNoFrom((eb) => columnas.map((c) => eb.val(fila[c]).as(c)))
        .where(sigueAbierta(stageId)) as never
    );
}

export const insertarFirma = (
  e: Ejecutor,
  stageId: string,
  fila: Insertable<Database["EvidenceSignature"]>
) => insertarSiSigueAbierta(e, "EvidenceSignature", stageId, fila);

export const insertarEvidencia = (
  e: Ejecutor,
  stageId: string,
  fila: Insertable<Database["Evidence"]>
) => insertarSiSigueAbierta(e, "Evidence", stageId, fila).returning("id");

export const usarPasskey = (e: Ejecutor, passkey: { id: string; counter: number }, ahora: Date) =>
  e
    .updateTable("Passkey")
    .set({ counter: passkey.counter, lastUsedAt: ahora.getTime() })
    .where("id", "=", passkey.id);

/** El UNIQUE de `(stageId, sha256Hash)` (SPEC-219): otra subida del mismo archivo ganó la carrera. */
export const esEvidenciaRepetida = (error: unknown) =>
  String(error).includes("Evidence.stageId, Evidence.sha256Hash");

export const ultimoPaquete = (e: Ejecutor, stageId: string) =>
  e
    .selectFrom("EvidenceBundle")
    .select(["id", "commitmentHash"])
    .where("stageId", "=", stageId)
    .orderBy("createdAt", "desc")
    .limit(1)
    .executeTakeFirstOrThrow();

export const visibles = (e: Ejecutor, ids: readonly string[]) =>
  e.selectFrom("Evidence").select(EVIDENCE_SAFE_COLUMNS).where("id", "in", ids).execute();
