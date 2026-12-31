import { type ContractScheduleStage, montosPorEtapa } from "@plataforma/shared";
import { db } from "../lib/db.js";

/**
 * El cronograma de cada contrato de un proyecto: cuánto le toca a cada etapa por su peso y, si se
 * liberó, su registro (SPEC-902 G1-4). Lo leen el developer y el comprador.
 */
export async function cronogramasDe(
  projectId: string,
  contratos: readonly { id: string; totalMinorUnits: number }[]
): Promise<Map<string, ContractScheduleStage[]>> {
  const [etapas, liberaciones] = await Promise.all([
    db
      .selectFrom("Stage")
      .select(["sequenceOrder", "weightBps"])
      .where("projectId", "=", projectId)
      .orderBy("sequenceOrder", "asc")
      .execute(),
    db
      .selectFrom("PaymentAttestation")
      .leftJoin("OnChainEvent", (join) =>
        join
          .onRef("OnChainEvent.referenceId", "=", "PaymentAttestation.id")
          .on("OnChainEvent.eventType", "=", "PAYMENT_RELEASE")
      )
      .select([
        "PaymentAttestation.contractId as contractId",
        "PaymentAttestation.stageNumber as stageNumber",
        "PaymentAttestation.id as id",
        "PaymentAttestation.amountMinorUnits as amountMinorUnits",
        "PaymentAttestation.releasedAt as releasedAt",
        "OnChainEvent.commitment as commitment",
        "OnChainEvent.txid as txid",
        "OnChainEvent.status as anchorStatus"
      ])
      .where(
        "PaymentAttestation.contractId",
        "in",
        contratos.map((c) => c.id)
      )
      .execute()
  ]);

  const liberada = new Map(
    liberaciones.map(({ contractId, stageNumber, ...release }) => [
      `${contractId}/${stageNumber}`,
      release
    ])
  );
  const pesos = etapas.map((e) => e.weightBps);

  return new Map(
    contratos.map(({ id, totalMinorUnits }) => {
      const montos = montosPorEtapa(totalMinorUnits, pesos);
      return [
        id,
        etapas.map(({ sequenceOrder }, i) => ({
          stageNumber: sequenceOrder,
          amountMinorUnits: montos[i]!,
          release: liberada.get(`${id}/${sequenceOrder}`) ?? null
        }))
      ];
    })
  );
}
