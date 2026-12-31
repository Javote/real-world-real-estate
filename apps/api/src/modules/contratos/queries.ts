import type { Ejecutor } from "../../platform/audit.js";

export const vigente = (e: Ejecutor, contractId: string) =>
  e
    .selectFrom("ContractDocument")
    .leftJoin("OnChainEvent", (join) =>
      join
        .onRef("OnChainEvent.referenceId", "=", "ContractDocument.contractId")
        .on("OnChainEvent.eventType", "=", "CONTRACT_DOCUMENT")
    )
    .select([
      "ContractDocument.storagePath as storagePath",
      "ContractDocument.sha256Hash as sha256Hash",
      "ContractDocument.uploadedAt as uploadedAt",
      "ContractDocument.confirmedAt as confirmedAt",
      "OnChainEvent.txid as txid"
    ])
    .where("ContractDocument.contractId", "=", contractId)
    .where("ContractDocument.replacedAt", "is", null)
    .executeTakeFirst();

/** Lo que se ancla del contrato, además del hash. La ruta ya comprobó que existe. */
export const loPactado = (e: Ejecutor, contractId: string) =>
  e
    .selectFrom("Contract")
    .innerJoin("Unit", "Unit.id", "Contract.unitId")
    .select([
      "Unit.projectId as projectId",
      "Contract.totalMinorUnits as totalMinorUnits",
      "Contract.currency as currency"
    ])
    .where("Contract.id", "=", contractId)
    .executeTakeFirstOrThrow();

/** El que confirmó el comprador no se toca. */
export const reemplazarVigente = (e: Ejecutor, contractId: string, ahora: Date) =>
  e
    .updateTable("ContractDocument")
    .set({ replacedAt: ahora })
    .where("contractId", "=", contractId)
    .where("replacedAt", "is", null)
    .where("confirmedAt", "is", null);

type Nuevo = {
  id: string;
  contractId: string;
  uploadedById: string;
  storagePath: string;
  sha256Hash: string;
  sizeBytes: number;
  uploadedAt: Date;
};

/** Entra solo si no quedó otro vigente: el comprador pudo confirmarlo mientras este subía. */
export function insertar(e: Ejecutor, nuevo: Nuevo) {
  const columnas = Object.keys(nuevo) as (keyof Nuevo)[];
  return e
    .insertInto("ContractDocument")
    .columns(columnas)
    .expression(
      e
        .selectNoFrom((eb) => columnas.map((c) => eb.val(nuevo[c]).as(c)))
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom("ContractDocument")
                .select("ContractDocument.id")
                .where("ContractDocument.contractId", "=", nuevo.contractId)
                .where("ContractDocument.replacedAt", "is", null)
            )
          )
        )
    )
    .returning(["sha256Hash", "uploadedAt", "confirmedAt"]);
}

/** Solo el vigente, y solo si es el que vio: mientras tanto el developer pudo reemplazarlo. */
export const confirmar = (e: Ejecutor, contractId: string, sha256Hash: string, ahora: Date) =>
  e
    .updateTable("ContractDocument")
    .set({ confirmedAt: ahora })
    .where("contractId", "=", contractId)
    .where("sha256Hash", "=", sha256Hash)
    .where("replacedAt", "is", null)
    .where("confirmedAt", "is", null)
    .returning(["sha256Hash", "uploadedAt", "confirmedAt"]);
