import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import { Cuid, FiltroDeNotificaciones, NoLeidas, Notificacion, ROLES } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

const LAS_SUYAS: Guard = {
  roles: [...ROLES],
  acceso: { scopeEnQuery: "Notification.userId = usuario" }
};
// El listado es del investor (M2-D5 §4); la campana y el "leída" son de cualquier rol.
const LAS_DEL_INVESTOR: Guard = { ...LAS_SUYAS, roles: ["admin", "buyer"] };

/** Los avisos de quien pide. */
export class NotificacionesApi extends HttpApiGroup.make("notificaciones")
  .add(
    HttpApiEndpoint.get("noLeidas", "/notifications/unread-count", { success: NoLeidas })
      .annotate(ReglaDeAcceso, LAS_SUYAS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.patch("marcarLeida", "/notifications/:id/read", {
      params: { id: Cuid },
      success: HttpApiSchema.NoContent,
      // La de otro es 404, no 403: no se confirma que exista.
      error: errorDeclarado("NOT_FOUND", "Notification not found")
    })
      .annotate(ReglaDeAcceso, LAS_SUYAS)
      .annotate(ClaseDeLaRuta, "libre")
  )
  .add(
    HttpApiEndpoint.get("delInvestor", "/investor/notifications", {
      query: FiltroDeNotificaciones,
      success: Schema.Array(Notificacion)
    })
      .annotate(ReglaDeAcceso, LAS_DEL_INVESTOR)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .middleware(Autorizacion)
  // El query era `strictObject`: una clave de más es 400, no un filtro que se ignora.
  .annotate(HttpApi.QueryParseOptions, { errors: "all", onExcessProperty: "error" }) {}
