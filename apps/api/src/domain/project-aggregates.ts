import { avanceDeEtapas } from "@plataforma/shared";
import { agrupar } from "../lib/arrays.js";
import { db, type IdsDeProyectos } from "../lib/db.js";

export interface AgregadoDeProyecto {
  stageCount: number;
  progress: number;
  priceFromMinorUnits: number | null;
  priceCurrency: string | null;
  sizeMinM2: number | null;
  sizeMaxM2: number | null;
}

/** Lee etapas y unidades de todos una vez y devuelve cómo sacar el agregado de cada uno. */
export async function agregadosDeProyectos(
  ids: IdsDeProyectos
): Promise<(id: string) => AgregadoDeProyecto> {
  const [stages, unidades] = await Promise.all([
    db
      .selectFrom("Stage")
      .select(["projectId", "state", "weightBps"])
      .where("projectId", "in", ids)
      .execute(),
    db
      .selectFrom("Unit")
      .select(["projectId", "priceMinorUnits", "currency", "sizeM2"])
      .where("projectId", "in", ids)
      .execute()
  ]);
  const stagesDe = agrupar(stages, (s) => s.projectId);
  const unidadesDe = agrupar(unidades, (u) => u.projectId);

  return (id) => {
    const suyos = stagesDe.get(id) ?? [];
    const suyas = unidadesDe.get(id) ?? [];
    const conPrecio = suyas.filter((u) => u.priceMinorUnits !== null);
    const monedas = new Set(conPrecio.map((u) => u.currency));

    const barata =
      monedas.size === 1
        ? conPrecio.reduce((min, u) => (u.priceMinorUnits! < min.priceMinorUnits! ? u : min))
        : null;

    const medidas = suyas.map((u) => u.sizeM2).filter((m): m is number => m !== null);

    return {
      stageCount: suyos.length,
      progress: avanceDeEtapas(suyos),
      priceFromMinorUnits: barata?.priceMinorUnits ?? null,
      priceCurrency: barata?.currency ?? null,
      sizeMinM2: medidas.length ? Math.min(...medidas) : null,
      sizeMaxM2: medidas.length ? Math.max(...medidas) : null
    };
  };
}
