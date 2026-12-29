import { HttpApi } from "effect/http-api";
import { AperturasApi } from "./aperturas";
import { AuditApi } from "./audit";
import { AuthApi } from "./auth";
import { DisputasApi } from "./disputas";
import { DossierApi } from "./dossier";
import { EncuestasApi } from "./encuestas";
import { EvidenceApi } from "./evidence";
import { MetricasApi } from "./metricas";
import { NotificacionesApi } from "./notificaciones";
import { PasskeysApi } from "./passkeys";
import { ProfileApi } from "./profile";
import { UsersApi } from "./users";

export { AperturasApi } from "./aperturas";
export { AuditApi } from "./audit";
export { AuthApi } from "./auth";
export { DisputasApi } from "./disputas";
export { DossierApi, DossierNoEncontrado, FirmaNueva } from "./dossier";
export { EncuestasApi } from "./encuestas";
export { ERRORES, type ErrorDeApi, errorDeclarado, esErrorDeApi } from "./errores";
export * as Esquemas from "./esquemas";
export { EvidenceApi, NingunArchivoAceptado } from "./evidence";
export { MetricasApi } from "./metricas";
export { NotificacionesApi } from "./notificaciones";
export { PasskeysApi } from "./passkeys";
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
  Publico,
  ReglaDeAcceso,
  SinSesion
} from "./seguridad";

/**
 * El contrato en Effect (R3 del `PLAN-2026-12-01-stack-nuevo`), módulo por módulo: lo que está acá
 * lo sirve el HttpApi, y lo demás sigue en Express. Entrada aparte del índice, que sigue sin `effect`.
 */
export class Api extends HttpApi.make("propnexus")
  .add(AuthApi)
  .add(DossierApi)
  .add(ProfileApi)
  .add(UsersApi)
  .add(PasskeysApi)
  .add(AperturasApi)
  .add(EncuestasApi)
  .add(MetricasApi)
  .add(NotificacionesApi)
  .add(AuditApi)
  .add(DisputasApi)
  .add(EvidenceApi)
  // Como Zod: el 400 lista todo lo que está mal, no solo lo primero.
  .annotate(HttpApi.PayloadParseOptions, { errors: "all" })
  .prefix("/api/v1") {}
