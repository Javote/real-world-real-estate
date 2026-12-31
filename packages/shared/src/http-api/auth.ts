import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { Ingreso, ROLES, SesionIniciada, Yo } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, Publico, ReglaDeAcceso } from "./seguridad";

const QUIEN_PIDE: Guard = { roles: [...ROLES], acceso: { scopeEnQuery: "User.id = usuario" } };

/**
 * El login y quién soy (BA3). El login es lo único público del grupo: su middleware es `Publico`,
 * no `Autorizacion`, y su limitador lo pone el montaje, delante del HttpApi.
 */
export class AuthApi extends HttpApiGroup.make("auth")
  .add(
    HttpApiEndpoint.post("ingresar", "/auth/login", { payload: Ingreso, success: SesionIniciada })
      .middleware(Publico)
      .annotate(ReglaDeAcceso, { sinSesion: true })
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    // Un usuario borrado entre el guard y la lectura es una sesión que no vale: el 401 de
    // `Autorizacion`, no un 500.
    HttpApiEndpoint.get("yo", "/auth/me", { success: Yo })
      .middleware(Autorizacion)
      .annotate(ReglaDeAcceso, QUIEN_PIDE)
      .annotate(ClaseDeLaRuta, "lectura")
  ) {}
