import { HttpApi } from "effect/http-api";
import { AperturasApi } from "./aperturas";
import { AuditApi } from "./audit";
import { AuthApi } from "./auth";
import { CertifierApi } from "./certifier";
import { ContratosApi } from "./contratos";
import { DeveloperApi } from "./developer";
import { DisputasApi } from "./disputas";
import { DossierApi } from "./dossier";
import { EncuestasApi } from "./encuestas";
import { EvidenceApi } from "./evidence";
import { MetricasApi } from "./metricas";
import { NotificacionesApi } from "./notificaciones";
import { PasskeysApi } from "./passkeys";
import { ProfileApi } from "./profile";
import { ProjectApi } from "./project";
import { StageApi } from "./stage";
import { UsersApi } from "./users";
import { WalletsApi } from "./wallets";

export { AperturasApi } from "./aperturas";
export { AuditApi } from "./audit";
export { AuthApi } from "./auth";
export { CertifierApi } from "./certifier";
export { ContratosApi, TOPE_DEL_CONTRATO } from "./contratos";
export { CuotaDeAnclajesAgotada, DeveloperApi, TOPE_DE_LA_PORTADA } from "./developer";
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
export { ProjectApi } from "./project";
export { StageApi } from "./stage";
export { UsersApi, UsuarioNoEncontrado } from "./users";
export { WalletsApi } from "./wallets";

/** Lo que viaja por el cable de un esquema: el tipo que tipa el cliente fino de la web (D2). */
export type EnElCable<S extends { readonly Encoded: unknown }> = S["Encoded"];
export {
  Autorizacion,
  ClaseDeLaRuta,
  CurrentUser,
  Idempotencia,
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
  .add(WalletsApi)
  .add(AperturasApi)
  .add(EncuestasApi)
  .add(MetricasApi)
  .add(NotificacionesApi)
  .add(AuditApi)
  .add(DisputasApi)
  .add(EvidenceApi)
  .add(StageApi)
  .add(CertifierApi)
  .add(ProjectApi)
  .add(DeveloperApi)
  .add(ContratosApi)
  // Como Zod: el 400 lista todo lo que está mal, no solo lo primero.
  .annotate(HttpApi.PayloadParseOptions, { errors: "all" })
  .prefix("/api/v1") {}
