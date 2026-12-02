import type { DisputeStatus } from "./disputes";
import type { DossierStatus } from "./dossier";
import type { InvitationStatus } from "./invitation";
import type { ProjectStatus } from "./project";
import type { OnChainEventStatus } from "./stage";
import type { UnitStatus } from "./unit";

/**
 * Un evento de una máquina de estados: desde qué estados vale y a cuál lleva. La API lo escribe como
 * `SET status = hacia WHERE status IN desde`, en la misma sentencia (`transicionar`): la transición es
 * el `WHERE`, no un `if` antes de escribir.
 */
export interface Evento<E extends string> {
  readonly desde: readonly E[];
  readonly hacia: E;
}

export type Maquina<E extends string> = Readonly<Record<string, Evento<E>>>;

/** La de compra (`Invitation`) y la del certifier (`CertifierInvitation`): la misma máquina, dos tablas. */
export const MAQUINA_INVITACION = {
  aceptar: { desde: ["pending"], hacia: "accepted" },
  rechazar: { desde: ["pending"], hacia: "declined" }
} as const satisfies Maquina<InvitationStatus>;

/** `vender` sale también de `available`: aceptar no exige que la unidad haya estado reservada. */
export const MAQUINA_UNIDAD = {
  reservar: { desde: ["available"], hacia: "reserved" },
  vender: { desde: ["available", "reserved"], hacia: "sold" },
  liberar: { desde: ["reserved"], hacia: "available" }
} as const satisfies Maquina<UnitStatus>;

/**
 * Firmar y rechazar solo parten de `compiled`, y `signed` es terminal (dueño, 2026-10-01).
 * `recompilar` no lo escribe nadie: un `rejected` se lee `compiled` cuando lo que compromete ya no es lo
 * que se rechazó (su `masterHash` cambió), y así lo calcula la API al leer.
 */
export const MAQUINA_DOSSIER = {
  firmar: { desde: ["compiled"], hacia: "signed" },
  rechazar: { desde: ["compiled"], hacia: "rejected" },
  recompilar: { desde: ["rejected"], hacia: "compiled" }
} as const satisfies Maquina<DossierStatus>;

export const MAQUINA_DISPUTA = {
  resolver: { desde: ["Open"], hacia: "Resolved" }
} as const satisfies Maquina<DisputeStatus>;

/**
 * El anclaje de un `OnChainEvent`. Nace `Pending` y sin TXID; registrar el recibo le pone TXID sin
 * cambiarle el estado. `reclamar` es tomarlo para anclarlo (de nuevo): desde `Failed`, o desde un
 * `Pending` que nadie toca hace más que el vencimiento, que la API pone en el `WHERE` (por eso es la
 * única que vuelve a su propio estado). `Confirmed` es terminal.
 */
export const MAQUINA_ANCLAJE = {
  fallar: { desde: ["Pending"], hacia: "Failed" },
  confirmar: { desde: ["Pending"], hacia: "Confirmed" },
  reclamar: { desde: ["Failed", "Pending"], hacia: "Pending" }
} as const satisfies Maquina<OnChainEventStatus>;

/**
 * Cómo nace una fila y a qué estados de su enum no lleva ningún evento (AUDITORIA-2026-12-01 P9). Se
 * quedan en el enum: M2-D1 y M2-D3 los muestran, y el diseño gana (dueño, 2026-09-09). Una pantalla que
 * los filtra o los pinta espera la transición que los produzca; hasta entonces, no hay camino a ellos.
 */
export interface Dominio<E extends string> {
  readonly inicial: E;
  readonly sinEventoDeEntrada: readonly E[];
}

/** Nada entrega una unidad: `delivered` no tiene evento. */
export const DOMINIO_UNIDAD = {
  inicial: "available",
  sinEventoDeEntrada: ["delivered"]
} as const satisfies Dominio<UnitStatus>;

/**
 * El proyecto no tiene máquina: nace `planning` en el alta del developer, y el resto solo lo pone el
 * admin a mano, al crearlo o editarlo (`POST` y `PATCH /projects`), sin evento ni guarda.
 */
export const DOMINIO_PROYECTO = {
  inicial: "planning",
  sinEventoDeEntrada: ["in_progress", "delayed", "completed"]
} as const satisfies Dominio<ProjectStatus>;
