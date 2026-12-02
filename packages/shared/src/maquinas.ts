import type { DossierStatus } from "./dossier";
import type { InvitationStatus } from "./invitation";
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
