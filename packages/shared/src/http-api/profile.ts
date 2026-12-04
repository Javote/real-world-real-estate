import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { ActualizarPerfil, ActualizarPreferencias, Perfil, Preferencias, ROLES } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// Lo suyo de cada uno: el filtro es el usuario de la sesión, no un parámetro.
const LO_SUYO: Guard = { roles: [...ROLES], acceso: { scopeEnQuery: "User.id = usuario" } };

/** El perfil de quien pide (BA3): lo lee y lo cambia él mismo. */
export class ProfileApi extends HttpApiGroup.make("profile")
  .add(
    HttpApiEndpoint.get("leer", "/profile", { success: Perfil })
      .annotate(ReglaDeAcceso, LO_SUYO)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.patch("actualizar", "/profile", {
      payload: ActualizarPerfil,
      success: Perfil
    })
      .annotate(ReglaDeAcceso, LO_SUYO)
      .annotate(ClaseDeLaRuta, "libre")
  )
  .add(
    HttpApiEndpoint.patch("preferencias", "/profile/notifications", {
      payload: ActualizarPreferencias,
      success: Preferencias
    })
      .annotate(ReglaDeAcceso, LO_SUYO)
      .annotate(ClaseDeLaRuta, "libre")
  )
  .middleware(Autorizacion)
  // Los cuerpos del perfil eran `strictObject`: una clave de más es 400, no se ignora.
  .annotate(HttpApi.PayloadParseOptions, { errors: "all", onExcessProperty: "error" }) {}
