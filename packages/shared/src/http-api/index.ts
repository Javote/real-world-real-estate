import { HttpApi } from "effect/http-api";
import { DossierApi } from "./dossier";
import { ProfileApi } from "./profile";
import { UsersApi } from "./users";

export { DossierApi, DossierNoEncontrado, FirmaNueva } from "./dossier";
export { ERRORES, type ErrorDeApi, errorDeclarado, esErrorDeApi } from "./errores";
export * as Esquemas from "./esquemas";
export { ProfileApi } from "./profile";
export { UsersApi, UsuarioNoEncontrado } from "./users";

/** Lo que viaja por el cable de un esquema: el tipo que tipa el cliente fino de la web (D2). */
export type EnElCable<S extends { readonly Encoded: unknown }> = S["Encoded"];
export {
  Autorizacion,
  ClaseDeLaRuta,
  CurrentUser,
  NoEncontradoPorElGuard,
  PedidoInvalido,
  Prohibido,
  ReglaDeAcceso,
  SinSesion
} from "./seguridad";

/**
 * El contrato en Effect (R3 del `PLAN-2026-12-01-stack-nuevo`), módulo por módulo: lo que está acá
 * lo sirve el HttpApi, y deja de estar en el de oRPC. Entrada aparte del índice, que sigue sin `effect`.
 */
export class Api extends HttpApi.make("propnexus")
  .add(DossierApi)
  .add(ProfileApi)
  .add(UsersApi)
  .prefix("/api/v1") {}
