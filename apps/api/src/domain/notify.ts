import { db } from "../lib/db.js";
import {
  type EntradaDeNotificacion,
  type EntradasDeNotificacion,
  notify as notificar
} from "../platform/notify.js";

// La forma vieja, sobre `notify()` de `platform/`: después del commit y tragándose el error. Las
// llamadas se van con su módulo en A4 (SPEC-616), a la nueva, que va en el lote de la mutación.
async function notificarSinTirar(entradas: EntradasDeNotificacion): Promise<void> {
  try {
    await notificar(db, entradas).execute();
  } catch (error) {
    console.error(
      Array.isArray(entradas)
        ? "[notify] no se pudieron registrar las notificaciones"
        : "[notify] no se pudo registrar la notificación",
      { titleKey: (Array.isArray(entradas) ? entradas[0] : entradas).titleKey, error }
    );
  }
}

export async function notify(input: EntradaDeNotificacion): Promise<void> {
  await notificarSinTirar(input);
}

type AvisoDeProyecto = Pick<EntradaDeNotificacion, "category" | "titleKey" | "params">;

export async function notifyUnitInvestors(
  units: { unitId: string; investorId: string }[],
  input: AvisoDeProyecto
): Promise<void> {
  const [primera, ...resto] = units.map((u) => ({
    userId: u.investorId,
    category: input.category,
    titleKey: input.titleKey,
    ...(input.params ? { params: input.params } : {}),
    unitId: u.unitId
  }));
  if (!primera) return;
  await notificarSinTirar([primera, ...resto]);
}

/** A quien compró una unidad del proyecto, un aviso por unidad. */
export async function notifyProjectInvestors(
  projectId: string,
  aviso: AvisoDeProyecto
): Promise<void> {
  const unidades = await db
    .selectFrom("Unit")
    .select(["id as unitId", "investorId"])
    .where("projectId", "=", projectId)
    .where("investorId", "is not", null)
    .$narrowType<{ investorId: string }>()
    .execute();
  await notifyUnitInvestors(unidades, aviso);
}

/** A cada developer del proyecto. */
export async function notifyProjectDevelopers(
  projectId: string,
  aviso: AvisoDeProyecto
): Promise<void> {
  const [primero, ...resto] = await db
    .selectFrom("ProjectMember")
    .select("userId")
    .where("projectId", "=", projectId)
    .where("membershipRole", "=", "developer")
    .execute();
  if (!primero) return;
  const entrada = ({ userId }: { userId: string }) => ({ userId, ...aviso });
  await notificarSinTirar([entrada(primero), ...resto.map(entrada)]);
}
