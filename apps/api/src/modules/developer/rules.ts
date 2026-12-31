import {
  DEFAULT_STAGE_CATALOG,
  elOperadorPuedeFirmar,
  INITIAL_STAGE_STATE,
  politicaDeLaEtapa
} from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import { createId } from "../../db/id.js";

type Alta = typeof Esquemas.CrearProyectoDelDeveloper.Type;
type Configuracion = typeof Esquemas.ConfiguracionDeEtapa.Type;

/** Lo que una etapa configura además del peso: si no dice nada, nace con el operador y sin plazo. */
export const configuraFirmas = (c: Configuracion) =>
  c.start !== undefined ||
  c.review !== undefined ||
  c.fallback !== undefined ||
  c.deadline !== undefined;

const plazoDe = (deadline: string | undefined) => (deadline ? Date.parse(deadline) : 0);

/** El datum guarda el plazo en milisegundos desde 1970, y el 0 es "sin plazo". */
export const plazoImposible = (c: Configuracion) =>
  c.deadline !== undefined && plazoDe(c.deadline) <= 0;

/** El operador tiene que poder mover el hilo solo (piloto con admin), o nace trabado para siempre. */
export const trabaElHilo = (operador: string) => (c: Configuracion) =>
  !elOperadorPuedeFirmar(
    politicaDeLaEtapa(c, operador, { weightBps: c.weightBps, deadline: plazoDe(c.deadline) }),
    operador
  );

export type FilasDelAlta = ReturnType<typeof filasDelAlta>;

/** Todo lo que entra con un proyecto nuevo: su developer, las etapas del catálogo y sus eventos. */
export function filasDelAlta(input: {
  alta: Alta;
  actorId: string;
  ahora: Date;
  conPoliticas: boolean;
}) {
  const { alta, actorId, ahora } = input;
  const projectId = createId();
  const etapas = DEFAULT_STAGE_CATALOG.map((etapa, i) => ({
    id: createId(),
    projectId,
    name: etapa.name,
    sequenceOrder: etapa.sequenceOrder,
    state: INITIAL_STAGE_STATE,
    validationCritical: 1 as const,
    weightBps: alta.stages?.[i]?.weightBps ?? etapa.weightBps,
    createdAt: ahora,
    updatedAt: ahora
  }));
  return {
    proyecto: {
      id: projectId,
      name: alta.name,
      slug: alta.slug,
      address: alta.address ?? null,
      city: alta.city ?? null,
      country: alta.country ?? null,
      latitude: alta.latitude,
      longitude: alta.longitude,
      totalUnits: alta.totalUnits ?? 0,
      estimatedDelivery: alta.estimatedDelivery ? new Date(alta.estimatedDelivery) : null,
      createdAt: ahora,
      updatedAt: ahora
    },
    miembro: {
      id: createId(),
      userId: actorId,
      projectId,
      membershipRole: "developer",
      createdAt: ahora
    },
    etapas,
    eventos: etapas.map((etapa) => ({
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
    })),
    // Con hilos v2, cada etapa nace con su política: la fila es lo que hace v2 a su hilo (D-112).
    politicas: input.conPoliticas
      ? etapas.map((etapa, i) => {
          const { start, review, fallback, deadline } = alta.stages?.[i] ?? {};
          return {
            stageId: etapa.id,
            signers: JSON.stringify({ start, review, fallback }),
            deadline: plazoDe(deadline),
            createdAt: ahora
          };
        })
      : []
  };
}
