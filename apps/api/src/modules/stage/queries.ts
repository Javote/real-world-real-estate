import type { Database } from "../../db/types.js";
import type { Updateable } from "../../lib/kysely.js";
import type { Ejecutor } from "../../platform/audit.js";
import { columnasDeProyecto } from "../../platform/estado-del-proyecto.js";
import { EVIDENCE_SAFE_COLUMNS } from "../../routes/_shared.js";

/** La etapa con su evidencia y su proyecto, en un solo viaje. La guarda ya probó que existe. */
export async function detalle(e: Ejecutor, id: string) {
  const suya = e.selectFrom("Stage").where("Stage.id", "=", id);
  const [etapa, evidences, project] = await Promise.all([
    suya.selectAll().executeTakeFirstOrThrow(),
    e.selectFrom("Evidence").select(EVIDENCE_SAFE_COLUMNS).where("stageId", "=", id).execute(),
    e
      .selectFrom("Project")
      .select(columnasDeProyecto())
      .where("id", "in", suya.select("Stage.projectId"))
      .executeTakeFirstOrThrow()
  ]);
  return { ...etapa, evidences, project };
}

export const actualizar = (e: Ejecutor, id: string, cambio: Updateable<Database["Stage"]>) =>
  e.updateTable("Stage").set(cambio).where("id", "=", id).returningAll();

/**
 * La identidad se congela con el primer evento del hilo que no falló, no con el primer TXID: un mint en
 * vuelo, o uno que salió sin que se escribiera, ya la fijó en la cadena. Va en el `WHERE` para que un
 * mint que arranca en el medio también la frene (H8).
 */
export const actualizarSinHilo = (e: Ejecutor, id: string, cambio: Updateable<Database["Stage"]>) =>
  actualizar(e, id, cambio).where((eb) =>
    eb.not(
      eb.exists(
        eb
          .selectFrom("OnChainEvent")
          .select("OnChainEvent.id")
          .where("OnChainEvent.stageId", "=", id)
          .where("OnChainEvent.eventType", "in", ["STAGE_CREATED", "STAGE_TRANSITION"])
          .where((ev) =>
            ev.or([
              ev("OnChainEvent.status", "!=", "Failed"),
              ev("OnChainEvent.outputRef", "is not", null)
            ])
          )
      )
    )
  );
