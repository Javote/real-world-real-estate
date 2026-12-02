import type { ClaseDeAgente } from "@plataforma/shared/contract";
import type { Request } from "express";

/** Lo que distingue un token de agente de la sesión de la web en el `Authorization` (SPEC-701 R5). */
export const PREFIJO_DE_TOKEN = "pnx_";

/** Lo que puede hacer un token de agente (SPEC-701 R5): `lectura` no muta; `escritura`, lo que no es `nunca`. */
export const ALCANCES_DE_AGENTE = ["lectura", "escritura"] as const;
export type AlcanceDeAgente = (typeof ALCANCES_DE_AGENTE)[number];

const PERMITE: Record<AlcanceDeAgente, Record<ClaseDeAgente, boolean>> = {
  lectura: { lectura: true, libre: false, ancla: false, nunca: false },
  escritura: { lectura: true, libre: true, ancla: true, nunca: false }
};

export const FUERA_DEL_ALCANCE = "Agent token scope does not allow this route";

/** El mismo cruce filtra `tools/list` (P3) y rechaza con 403 la request de un token (P4). */
export function alcancePermite(alcance: AlcanceDeAgente, clase: ClaseDeAgente): boolean {
  return PERMITE[alcance][clase];
}

/**
 * La clase de la ruta de Express que atiende `req`, con la clave del inventario (`MÉTODO /path/:param`).
 * Solo vale adentro de un middleware de la ruta, donde `req.route` ya existe. Sin clase, `nunca`.
 */
export function claseDeRutaExpress(req: Request): ClaseDeAgente {
  const path = `${req.baseUrl}${(req.route as { path: string }).path}`.replace(/\/$/, "");
  return CLASE_DE_AGENTE_EN_EXPRESS[`${req.method} ${path}`] ?? "nunca";
}

/**
 * La clase de agente de las rutas que todavía viven en Express (SPEC-701 R2). Las del router oRPC la
 * declaran en `meta.agente`, en el contrato; A4 muda cada entrada de acá a su `meta` con el módulo.
 * Una ruta que no está ni acá ni en su `meta` es `nunca`.
 */
export const CLASE_DE_AGENTE_EN_EXPRESS: Readonly<Record<string, ClaseDeAgente>> = {
  "POST /api/v1/auth/login": "nunca",
  "GET /api/v1/auth/me": "lectura",

  "GET /api/v1/users": "nunca",
  "POST /api/v1/users": "nunca",
  "GET /api/v1/users/:id": "nunca",
  "PATCH /api/v1/users/:id": "nunca",
  "DELETE /api/v1/users/:id": "nunca",

  "GET /api/v1/projects": "lectura",
  "POST /api/v1/projects": "nunca",
  "GET /api/v1/projects/:id": "lectura",
  "PATCH /api/v1/projects/:id": "nunca",
  "DELETE /api/v1/projects/:id": "nunca",
  "GET /api/v1/projects/:id/members": "lectura",
  "POST /api/v1/projects/:id/members": "nunca",
  "POST /api/v1/projects/:id/certifier-invitations": "nunca",
  "GET /api/v1/projects/:id/certifier-invitations": "nunca",
  "GET /api/v1/projects/:id/documents": "lectura",
  "GET /api/v1/projects/:id/building-schematic": "lectura",
  "GET /api/v1/projects/:id/developer": "lectura",
  "GET /api/v1/projects/:id/stages": "lectura",
  "POST /api/v1/projects/:id/stages/:stageId/retry-anchor": "nunca",
  "GET /api/v1/projects/:id/stages/:stageId": "lectura",

  "GET /api/v1/stages/:id": "lectura",
  "PATCH /api/v1/stages/:id": "libre",
  "PATCH /api/v1/stages/:id/state": "ancla",

  "GET /api/v1/evidence/:id": "lectura",
  "GET /api/v1/evidence/:id/download": "lectura",
  // Fija `issuingAuthority` y `authoritative`: "declara provenir de esta autoridad externa" (D-026).
  "PATCH /api/v1/evidence/:id": "nunca",
  "POST /api/v1/evidence/reconcile": "nunca",
  "POST /api/v1/evidence/:id/anchor": "nunca",
  "DELETE /api/v1/evidence/:id": "nunca",
  "GET /api/v1/evidence/:bundleId/proof/:fileHash": "lectura",
  "GET /api/v1/evidence/:bundleId/files": "lectura",

  "GET /api/v1/contracts/:contractId/releases": "lectura",

  "GET /api/v1/profile": "lectura",
  "PATCH /api/v1/profile": "libre",
  "PATCH /api/v1/profile/notifications": "libre",

  "GET /api/v1/audit-logs": "nunca",
  "GET /api/v1/audit-logs/telemetry/reservation-to-escrow": "nunca",

  "GET /api/v1/public/projects/:id/cover": "nunca",

  "GET /api/v1/investor/favorites": "lectura",
  "POST /api/v1/investor/favorites/:projectId": "libre",
  "DELETE /api/v1/investor/favorites/:projectId": "nunca",
  "GET /api/v1/investor/units": "lectura",
  "GET /api/v1/investor/units/:id": "lectura",
  "GET /api/v1/investor/units/:id/news": "lectura",
  "GET /api/v1/investor/invitations/:id": "lectura",
  "POST /api/v1/investor/invitations/:id/accept": "nunca",
  "POST /api/v1/investor/invitations/:id/decline": "nunca",
  "GET /api/v1/investor/contracts/:unitId": "lectura",

  "GET /api/v1/developer/projects": "lectura",
  "GET /api/v1/developer/projects/:id": "lectura",
  "POST /api/v1/developer/projects": "ancla",
  "GET /api/v1/developer/progress": "lectura",
  "GET /api/v1/developer/documents": "lectura",
  "GET /api/v1/developer/audit-log": "lectura",
  "POST /api/v1/developer/documents": "ancla",
  "GET /api/v1/developer/kpis": "lectura",
  "GET /api/v1/developer/geocode": "lectura",
  "GET /api/v1/developer/projects/:id/units": "lectura",
  "POST /api/v1/developer/projects/:id/units": "libre",
  "PATCH /api/v1/developer/units/:id": "libre",
  "GET /api/v1/developer/units": "lectura",
  "POST /api/v1/developer/projects/:id/invitations": "libre",
  "GET /api/v1/developer/projects/:id/contracts": "lectura",
  "POST /api/v1/developer/contracts/:id/releases/:stageNum": "ancla",
  "POST /api/v1/developer/projects/:id/stages/:stageId/evidence": "ancla",
  "PUT /api/v1/developer/projects/:id/cover": "libre",
  "GET /api/v1/developer/capital/summary": "lectura",
  "GET /api/v1/developer/capital/monthly": "lectura",
  "GET /api/v1/developer/capital/by-project": "lectura",
  "GET /api/v1/developer/investors": "lectura",

  "GET /api/v1/certifier/kpis": "lectura",
  "GET /api/v1/certifier/assignments": "lectura",
  "GET /api/v1/certifier/invitations": "lectura",
  "POST /api/v1/certifier/invitations/:id/accept": "nunca",
  "POST /api/v1/certifier/invitations/:id/decline": "nunca",
  "GET /api/v1/certifier/stages/:id": "lectura",
  "POST /api/v1/certifier/stages/:id/certify": "nunca",
  "POST /api/v1/certifier/stages/:id/observe": "nunca",
  "GET /api/v1/certifier/certificates": "lectura"
};
