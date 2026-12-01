import type { Database } from "../db/types.js";
import type { ExpressionBuilder } from "../lib/kysely.js";
import { entorno } from "./config.js";

export const VENTANA_DE_LA_CUOTA_MS = 24 * 60 * 60 * 1000;

/**
 * La cuota de anclajes de un usuario (SPEC-701 R4): cada anclaje paga con la wallet del servicio, y en
 * mainnet son 2 ADA bloqueadas por etapa más la fee (D-105). Cuenta los `OnChainEvent` de las últimas
 * 24 h en los proyectos donde el usuario es developer, y entra si caben `cantidad` más.
 *
 * Es una condición, no una lectura: va en el `WHERE` de la primera sentencia del lote que crea los
 * eventos, así que dos pedidos en paralelo no pueden leer los dos el mismo saldo.
 */
export function entraEnLaCuota(
  eb: ExpressionBuilder<Database, never>,
  userId: string,
  cantidad: number,
  ahora: Date
) {
  const recientes = eb
    .selectFrom("OnChainEvent")
    .select((s) => s.fn.countAll<number>().as("n"))
    .where("OnChainEvent.createdAt", ">=", new Date(ahora.getTime() - VENTANA_DE_LA_CUOTA_MS))
    .where("OnChainEvent.projectId", "in", (s) =>
      s
        .selectFrom("ProjectMember")
        .select("ProjectMember.projectId")
        .where("ProjectMember.userId", "=", userId)
        .where("ProjectMember.membershipRole", "=", "developer")
    );

  return eb(recientes, "<=", entorno().ANCHOR_DAILY_QUOTA - cantidad);
}
