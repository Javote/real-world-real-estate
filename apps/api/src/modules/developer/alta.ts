import { estadoDelProyecto } from "@plataforma/shared";
import { CuotaDeAnclajesAgotada, type Esquemas } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import type { OnChainEventRow, StageRow } from "../../db/types.js";
import { enVuelo } from "../../domain/en-vuelo.js";
import { anchorEvent } from "../../domain/stage-transition.js";
import { anchorPortListo } from "../../lib/anchor.js";
import { entorno } from "../../platform/config.js";
import { Audit } from "../../platform/servicios/audit.js";
import { Db } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import { siChoca } from "../../platform/servicios/restricciones.js";
import * as q from "./queries.js";
import * as reglas from "./rules.js";

/**
 * Por qué la política pedida no se puede aplicar, o `null` si se puede (D-112). Sin hilos v2 no hay
 * dónde ponerla.
 */
const politicaInaplicable = Effect.fnUntraced(function* (
  configuradas: readonly (typeof Esquemas.ConfiguracionDeEtapa.Type)[]
) {
  const conFirmas = configuradas.filter(reglas.configuraFirmas);
  if (conFirmas.length === 0) return null;
  if (!entorno().HILOS_V2) return "Signers and deadlines need v2 threads, which are off here";
  if (conFirmas.some(reglas.plazoImposible)) {
    return "A stage deadline must be later than 1970-01-01T00:00:00Z";
  }
  const { operatorKeyHash: operador } = yield* Effect.promise(() => anchorPortListo());
  if (operador === null) return "Anchoring is disabled: the signers cannot be checked";
  return conFirmas.some(reglas.trabaElHilo(operador))
    ? "The operator cannot sign every transition of a stage, not even through the fallback"
    : null;
});

/** El alta de un proyecto con las etapas del catálogo, en un lote, y después un anclaje por etapa. */
export const crear = Effect.fnUntraced(function* (input: {
  alta: typeof Esquemas.CrearProyectoDelDeveloper.Type;
  actorId: string;
}) {
  if (!entorno().ALTA_DE_PROYECTOS) return yield* new ERRORES.PROJECT_CREATION_CLOSED();
  const inaplicable = yield* politicaInaplicable(input.alta.stages ?? []);
  if (inaplicable) return yield* new ERRORES.STAGE_POLICY_INVALID({ message: inaplicable });

  const { kysely, enLote } = yield* Db;
  const audit = yield* Audit;
  const filas = reglas.filasDelAlta({
    ...input,
    ahora: yield* DateTime.nowAsDate,
    conPoliticas: entorno().HILOS_V2
  });

  const [creados, , , ...resto] = yield* enLote(
    q.reclamarElAlta(kysely, filas, input.actorId),
    audit.siGano({
      actorUserId: input.actorId,
      action: "CREATE_PROJECT",
      entityType: "Project",
      entityId: filas.proyecto.id
    }),
    q.insertarMiembro(kysely, filas),
    ...q.insertarEtapas(kysely, filas),
    ...q.insertarEventos(kysely, filas),
    ...q.insertarPoliticas(kysely, filas)
  ).pipe(siChoca({ repetido: () => new ERRORES.RESOURCE_ALREADY_EXISTS() }));

  const [creado] = creados;
  if (!creado) {
    return yield* new CuotaDeAnclajesAgotada({ quota: entorno().ANCHOR_DAILY_QUOTA });
  }
  const total = filas.etapas.length;
  const etapas = (resto.slice(0, total) as [StageRow][]).map(([fila]) => fila);
  const eventos = (resto.slice(total, 2 * total) as [OnChainEventRow][]).map(([fila]) => fila);

  // Las que esperan su turno también cuentan: `retry-anchor` sobre una acuñaría un segundo hilo.
  const stages = yield* Effect.promise(() =>
    enVuelo(
      eventos.map((e) => e.id),
      async () => {
        const anclados: (StageRow & { anchor: OnChainEventRow })[] = [];
        for (const [i, etapa] of etapas.entries()) {
          anclados.push({ ...etapa, anchor: await anchorEvent(eventos[i]!, etapa, null) });
        }
        return anclados;
      }
    )
  );
  return { ...creado, status: estadoDelProyecto(stages.map((s) => s.state)), stages };
});
