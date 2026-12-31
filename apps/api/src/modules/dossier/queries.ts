import {
  type DossierId,
  type DossierSection,
  type DossierStatus,
  MAQUINA_DOSSIER,
  type ProjectId,
  type UnitId
} from "@plataforma/shared";
import type { Database } from "../../db/types.js";
import { anclajeDeLaEvidencia } from "../../domain/anchoring.js";
import { ultimoBundlePorStage } from "../../domain/stage-transition.js";
import { agrupar } from "../../lib/arrays.js";
import { type ExpressionBuilder, sql } from "../../lib/kysely.js";
import type { Ejecutor } from "../../platform/audit.js";
import type { Insumos } from "./rules.js";

/** La fila del dossier con lo que se muestra de su unidad y su proyecto. */
function filasDeDossier(e: Ejecutor) {
  return e
    .selectFrom("Dossier")
    .innerJoin("Unit", "Unit.id", "Dossier.unitId")
    .innerJoin("Project", "Project.id", "Unit.projectId")
    .leftJoin("User", "User.id", "Unit.investorId")
    .select([
      "Dossier.id as id",
      "Dossier.status as status",
      "Dossier.masterHash as masterHash",
      "Dossier.compiledAt as compiledAt",
      "Dossier.shareToken as shareToken",
      "Dossier.signedAt as signedAt",
      "Dossier.rejectionNote as rejectionNote",
      "Unit.id as unitId",
      "Unit.unitReference as unitReference",
      "Unit.investorId as investorId",
      "User.fullName as investorName",
      "Project.id as projectId",
      "Project.name as projectName"
    ])
    .$narrowType<{ id: DossierId; unitId: UnitId; projectId: ProjectId; status: DossierStatus }>();
}

export type FilaDeDossier = NonNullable<Awaited<ReturnType<typeof dossierPorId>>>;

export const dossierPorId = (e: Ejecutor, id: string) =>
  filasDeDossier(e).where("Dossier.id", "=", id).executeTakeFirst();

export const dossierDeLaUnidad = (e: Ejecutor, unitId: string) =>
  filasDeDossier(e).where("Dossier.unitId", "=", unitId).executeTakeFirst();

export const dossierPorToken = (e: Ejecutor, shareToken: string) =>
  filasDeDossier(e).where("Dossier.shareToken", "=", shareToken).executeTakeFirst();

/** Los que pueden estar esperando al notary: los `compiled` y los `rejected`, que vuelven si cambiaron. */
export const candidatosALaCola = (e: Ejecutor) =>
  filasDeDossier(e)
    .where("Dossier.status", "in", ["compiled", "rejected"])
    .orderBy("Dossier.compiledAt", "asc")
    .execute();

export async function firmadosPorNotary(e: Ejecutor, notaryId: string | null) {
  let query = e
    .selectFrom("Dossier")
    .select((eb) => eb.fn.countAll<number>().as("cantidad"))
    .where("status", "=", "signed");
  if (notaryId) query = query.where("signedById", "=", notaryId);
  return Number((await query.executeTakeFirstOrThrow()).cantidad);
}

/** Lo que compromete el dossier de cada unidad, en tres consultas para cualquier cantidad de unidades. */
export async function insumosDe(
  e: Ejecutor,
  unidades: { unitId: string; projectId: string }[]
): Promise<Map<string, Insumos>> {
  if (unidades.length === 0) return new Map();
  const proyectos = [...new Set(unidades.map((u) => u.projectId))];
  const unitIds = unidades.map((u) => u.unitId);

  const [stages, evidencia, releases] = await Promise.all([
    e
      .selectFrom("Stage")
      .leftJoin(ultimoBundlePorStage, "EvidenceBundle.stageId", "Stage.id")
      .leftJoin("OnChainEvent", (join) =>
        join
          .onRef("OnChainEvent.stageId", "=", "Stage.id")
          .on("OnChainEvent.eventType", "=", "STAGE_TRANSITION")
          .on("OnChainEvent.toState", "=", "Completed")
      )
      .select([
        "Stage.id as id",
        "Stage.projectId as projectId",
        "Stage.name as name",
        "EvidenceBundle.commitmentHash as commitmentHash",
        "OnChainEvent.txid as txid"
      ])
      .where("Stage.projectId", "in", proyectos)
      .orderBy("Stage.sequenceOrder", "asc")
      .execute(),
    e
      .selectFrom("Evidence")
      .leftJoin("OnChainEvent", (join) =>
        join.on("OnChainEvent.id", "=", anclajeDeLaEvidencia(sql.ref("Evidence.id")))
      )
      .select([
        "Evidence.id as id",
        "Evidence.projectId as projectId",
        "Evidence.originalFilename as filename",
        "Evidence.sha256Hash as sha256Hash",
        "Evidence.uploadedAt as uploadedAt",
        "OnChainEvent.txid as txid"
      ])
      .where("Evidence.projectId", "in", proyectos)
      .orderBy("Evidence.uploadedAt", "asc")
      .execute(),
    e
      .selectFrom("PaymentAttestation")
      .innerJoin("Contract", "Contract.id", "PaymentAttestation.contractId")
      .leftJoin("OnChainEvent", (join) =>
        join
          .onRef("OnChainEvent.referenceId", "=", "PaymentAttestation.id")
          .on("OnChainEvent.eventType", "=", "PAYMENT_RELEASE")
      )
      .select([
        "PaymentAttestation.id as id",
        "Contract.unitId as unitId",
        "PaymentAttestation.stageNumber as stageNumber",
        "OnChainEvent.commitment as commitment",
        "OnChainEvent.txid as txid",
        "PaymentAttestation.releasedAt as releasedAt"
      ])
      .where("Contract.unitId", "in", unitIds)
      .orderBy("PaymentAttestation.stageNumber", "asc")
      .execute()
  ]);

  const stagesDe = agrupar(stages, (s) => s.projectId);
  const evidenciaDe = agrupar(evidencia, (ev) => ev.projectId);
  const releasesDe = agrupar(releases, (r) => r.unitId);

  return new Map(
    unidades.map(({ unitId, projectId }) => [
      unitId,
      {
        stages: stagesDe.get(projectId) ?? [],
        evidencia: evidenciaDe.get(projectId) ?? [],
        releases: releasesDe.get(unitId) ?? []
      }
    ])
  );
}

/** El contrato de la unidad con su PDF vigente, para la revisión del notario (M2-D1 §4). */
export const contratoDelDossier = (e: Ejecutor, dossierId: string) =>
  e
    .selectFrom("Dossier")
    .innerJoin("Contract", "Contract.unitId", "Dossier.unitId")
    .leftJoin("ContractDocument", (join) =>
      join
        .onRef("ContractDocument.contractId", "=", "Contract.id")
        .on("ContractDocument.replacedAt", "is", null)
    )
    .leftJoin("OnChainEvent", (join) =>
      join
        .onRef("OnChainEvent.referenceId", "=", "Contract.id")
        .on("OnChainEvent.eventType", "=", "CONTRACT_DOCUMENT")
    )
    .select([
      "Contract.id as id",
      "Contract.totalMinorUnits as totalMinorUnits",
      "Contract.currency as currency",
      "ContractDocument.sha256Hash as sha256Hash",
      "ContractDocument.uploadedAt as uploadedAt",
      "ContractDocument.confirmedAt as confirmedAt",
      "OnChainEvent.txid as documentTxid"
    ])
    .where("Dossier.id", "=", dossierId)
    .executeTakeFirst();

/** De la más nueva a la más vieja. */
export const constanciasDe = (e: Ejecutor, dossierId: string) =>
  e
    .selectFrom("DossierSectionReview")
    .innerJoin("User", "User.id", "DossierSectionReview.reviewedById")
    .select([
      "DossierSectionReview.section as section",
      "DossierSectionReview.masterHash as masterHash",
      "DossierSectionReview.contractSha256 as contractSha256",
      "DossierSectionReview.reviewedAt as reviewedAt",
      "User.fullName as reviewedBy"
    ])
    .where("DossierSectionReview.dossierId", "=", dossierId)
    .orderBy("DossierSectionReview.reviewedAt", "desc")
    .$narrowType<{ section: DossierSection }>()
    .execute();

type Constancia = {
  id: string;
  dossierId: string;
  section: DossierSection;
  masterHash: string;
  contractSha256: string | null;
  reviewedById: string;
  reviewedAt: Date;
};

/** Entra solo si el dossier sigue esperando al notary, y una sola vez por lo que se vio. */
export function dejarConstancia(e: Ejecutor, nueva: Constancia) {
  const columnas = Object.keys(nueva) as (keyof Constancia)[];
  return e
    .insertInto("DossierSectionReview")
    .columns(columnas)
    .expression(
      e
        .selectFrom("Dossier")
        .select((eb) => columnas.map((c) => eb.val(nueva[c]).as(c)))
        .where("Dossier.id", "=", nueva.dossierId)
        .where((eb) => esperandoAlNotary(eb, nueva.masterHash))
    )
    .onConflict((oc) => oc.doNothing());
}

export const eventoDeFirma = (e: Ejecutor, dossierId: string) =>
  e
    .selectFrom("OnChainEvent")
    .selectAll()
    .where("referenceId", "=", dossierId)
    .where("eventType", "=", "DOSSIER_SIGNATURE")
    .executeTakeFirst();

/** El reclamo de la firma: lo gana uno solo, y solo si el dossier sigue esperando al notary. */
export const reclamarFirma = (
  e: Ejecutor,
  firma: { dossierId: string; masterHash: string; notaryId: string; ahora: Date }
) =>
  e
    .updateTable("Dossier")
    .set({
      status: MAQUINA_DOSSIER.firmar.hacia,
      masterHash: firma.masterHash,
      compiledAt: firma.ahora,
      signedById: firma.notaryId,
      signedAt: firma.ahora,
      rejectionNote: null
    })
    .where("id", "=", firma.dossierId)
    .where((eb) => esperandoAlNotary(eb, firma.masterHash))
    .returning("id")
    .executeTakeFirst();

/** El reclamo del rechazo, sin ejecutar: va primero en el `enLote` que lleva su audit. */
export const reclamarRechazo = (
  e: Ejecutor,
  rechazo: { dossierId: string; masterHash: string; nota: string }
) =>
  e
    .updateTable("Dossier")
    .set({
      status: MAQUINA_DOSSIER.rechazar.hacia,
      masterHash: rechazo.masterHash,
      rejectionNote: rechazo.nota
    })
    .where("id", "=", rechazo.dossierId)
    .where((eb) => esperandoAlNotary(eb, rechazo.masterHash))
    .returning("id");

// El mismo `esperaAlNotary` de rules.ts, escrito en SQL para que el reclamo lo vuelva a mirar.
function esperandoAlNotary(eb: ExpressionBuilder<Database, "Dossier">, hashActual: string) {
  return eb.or([
    eb("status", "=", "compiled"),
    eb.and([eb("status", "=", "rejected"), eb("masterHash", "!=", hashActual)])
  ]);
}

/** El token, solo si todavía no tiene uno: dos pedidos a la vez comparten el mismo link. */
export const reclamarToken = (e: Ejecutor, dossierId: string, token: string) =>
  e
    .updateTable("Dossier")
    .set({ shareToken: token })
    .where("id", "=", dossierId)
    .where("shareToken", "is", null)
    .returning("id");

export function firmas(
  e: Ejecutor,
  filtro: { limit: number; cursor: string | undefined; signedById: string | null }
) {
  let query = e
    .selectFrom("Dossier")
    .innerJoin("Unit", "Unit.id", "Dossier.unitId")
    .innerJoin("Project", "Project.id", "Unit.projectId")
    .leftJoin("OnChainEvent", (join) =>
      join
        .onRef("OnChainEvent.referenceId", "=", "Dossier.id")
        .on("OnChainEvent.eventType", "=", "DOSSIER_SIGNATURE")
    )
    .select([
      "Dossier.id as dossierId",
      "Dossier.masterHash as masterHash",
      "Dossier.signedAt as signedAt",
      "Unit.unitReference as unitReference",
      "Project.name as projectName",
      "OnChainEvent.txid as signatureTxid"
    ])
    .where("Dossier.status", "=", "signed")
    .orderBy("Dossier.signedAt", "desc")
    .limit(filtro.limit)
    .$narrowType<{ dossierId: DossierId }>();

  if (filtro.signedById) query = query.where("Dossier.signedById", "=", filtro.signedById);
  if (filtro.cursor) {
    query = query.where("Dossier.signedAt", "<", new Date(filtro.cursor).getTime());
  }
  return query.execute();
}
