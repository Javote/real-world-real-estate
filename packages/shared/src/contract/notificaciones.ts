import { oc } from "@orpc/contract";
import { z } from "zod";
import { userRoleSchema } from "../auth";
import { notificationQuerySchema, notificationSchema, unreadCountSchema } from "../notifications";
import { cuidParamSchema } from "../params";
import type { MetaDeProcedimiento } from "./guard";

const base = oc.$meta<MetaDeProcedimiento>({});

const SUYAS = {
  guard: {
    roles: [...userRoleSchema.options],
    acceso: { scopeEnQuery: "Notification.userId = usuario" }
  }
} satisfies MetaDeProcedimiento;

// El listado es del investor (M2-D5 §4); la campana y el "leída" son de cualquier rol.
const DEL_INVESTOR = {
  guard: {
    roles: ["admin", "buyer"],
    acceso: { scopeEnQuery: "Notification.userId = usuario" }
  }
} satisfies MetaDeProcedimiento;

export const notificacionesContrato = {
  noLeidas: base
    .route({ method: "GET", path: "/notifications/unread-count" })
    .meta({ ...SUYAS, agente: "lectura" })
    .output(unreadCountSchema),

  // La de otro es 404, no 403: no se confirma que exista.
  marcarLeida: base
    .route({ method: "PATCH", path: "/notifications/{id}/read", successStatus: 204 })
    .meta({ ...SUYAS, agente: "libre" })
    .errors({ NOT_FOUND: { status: 404, message: "Notification not found" } })
    .input(z.strictObject({ id: cuidParamSchema }))
    .output(z.void()),

  delInvestor: base
    .route({ method: "GET", path: "/investor/notifications" })
    .meta({ ...DEL_INVESTOR, agente: "lectura" })
    .input(notificationQuerySchema)
    .output(z.array(notificationSchema))
};
