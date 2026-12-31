import type { UnitStatus, UserRole } from "@plataforma/shared";
import { agrupar, porReferencia } from "../../lib/arrays.js";

/** El usuario de una membresía, aparte de la membresía. */
export function conSuUsuario<
  M extends { userId: string; email: string; fullName: string; role: UserRole }
>({ email, fullName, role, ...miembro }: M) {
  return { ...miembro, user: { id: miembro.userId, email, fullName, role } };
}

/** Las unidades de cada piso, en el orden en que una persona lee sus referencias. */
export const porPiso = (
  unidades: readonly {
    id: string;
    unitReference: string;
    floor: number | null;
    status: UnitStatus;
  }[]
) =>
  [...agrupar(unidades, (u) => u.floor)].map(([floor, units]) => ({
    floor,
    units: units.sort(porReferencia)
  }));

export const aniosEnActividad = (foundedYear: number | null, hoy: Date) =>
  foundedYear ? Math.max(0, hoy.getUTCFullYear() - foundedYear) : null;
