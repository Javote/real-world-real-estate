import type { UserRole } from "../auth";
import type { MembershipRole } from "../project";

// La regla de autorización como dato (D-088): la declara cada endpoint del HttpApi y cada
// ruta de Express, y la evalúa la API (`apps/api/src/middlewares/auth.ts`). Vive acá para escribirse una sola vez.

export type EntidadConProyecto =
  | "Stage"
  | "Evidence"
  | "EvidenceBundle"
  | "Unit"
  | "Contract"
  | "Dispute";

export type ProjectSource =
  | { param: string; en?: "path" | "query" }
  | {
      via: EntidadConProyecto;
      param: string;
      en?: "path" | "query" | "body";
      nombre?: string;
    };

export type OwnerSource =
  | { via: "Unit"; param: string }
  | { via: "Invitation"; param: string }
  | { via: "CertifierInvitation"; param: string }
  | { via: "ContractOfUnit"; param: string }
  | { via: "Contract"; param: string };

export type ReglaSimple =
  | { proyecto: ProjectSource; membresias: MembershipRole[] }
  | { dueño: OwnerSource }
  | { scopeEnQuery: string }
  | "soloRol";

export type ReglaDeAcceso = ReglaSimple | { alguna: [ReglaSimple, ReglaSimple, ...ReglaSimple[]] };

export type ReglaDeAutorizacion = { roles: UserRole[]; acceso: ReglaDeAcceso };

/** Las rutas públicas lo dicen explícito con `sinSesion`: ninguna queda abierta por omisión. */
export type Guard = ReglaDeAutorizacion | { sinSesion: true };

/**
 * Qué puede hacer con una ruta el agente de un usuario (SPEC-701 R2). `lectura` no muta;
 * `libre` muta sin tocar la cadena y se deshace; `ancla` escribe en Cardano o dispara un anclaje;
 * `nunca` atestigua, consiente, destruye o es del admin. Sin clase, es `nunca`.
 */
export const CLASES_DE_AGENTE = ["lectura", "libre", "ancla", "nunca"] as const;
export type ClaseDeAgente = (typeof CLASES_DE_AGENTE)[number];
