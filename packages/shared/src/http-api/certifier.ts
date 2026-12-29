import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import type { Guard, ReglaDeAutorizacion } from "../contract/guard";
import { errorDeclarado } from "./errores";
import {
  AsignacionDelCertifier,
  Cuid,
  EtapaAnclada,
  EtapaDelCertifier,
  InvitacionACertificar,
  KpisDelCertifier,
  ObservarEtapa,
  PaginaDeCertificados,
  PorCursor,
  queryConSuTipo
} from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";
import { ERRORES_DE_TRANSICION } from "./stage";

const con = (acceso: ReglaDeAutorizacion["acceso"]): Guard => ({
  roles: ["admin", "verifier"],
  acceso
});
const SUS_PROYECTOS = con({ scopeEnQuery: "projectScope(cualquier membresía)" });
const SU_ETAPA = con({ proyecto: { via: "Stage", param: "id" }, membresias: ["verifier"] });
const SU_INVITACION = con({ dueño: { via: "CertifierInvitation", param: "id" } });

const responder = <const Nombre extends string, const Ruta extends `/${string}`>(
  nombre: Nombre,
  ruta: Ruta
) =>
  HttpApiEndpoint.post(nombre, ruta, {
    params: { id: Cuid },
    success: InvitacionACertificar,
    error: errorDeclarado("INVITATION_NOT_PENDING", "Invitation is no longer pending")
  })
    .annotate(ReglaDeAcceso, SU_INVITACION)
    .annotate(ClaseDeLaRuta, "nunca");

/** Lo del certifier: sus etapas, su decisión sobre cada una y las invitaciones que recibe. */
export class CertifierApi extends HttpApiGroup.make("certifier")
  .add(
    HttpApiEndpoint.get("kpis", "/certifier/kpis", { success: KpisDelCertifier })
      .annotate(ReglaDeAcceso, SUS_PROYECTOS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("asignaciones", "/certifier/assignments", {
      success: Schema.Array(AsignacionDelCertifier)
    })
      .annotate(ReglaDeAcceso, SUS_PROYECTOS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("etapa", "/certifier/stages/:id", {
      params: { id: Cuid },
      success: EtapaDelCertifier
    })
      .annotate(ReglaDeAcceso, SU_ETAPA)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  // Certificar y observar atestiguan: los hace una persona, nunca un agente (SPEC-701).
  .add(
    HttpApiEndpoint.post("certificar", "/certifier/stages/:id/certify", {
      params: { id: Cuid },
      success: EtapaAnclada.pipe(HttpApiSchema.status(201)),
      error: ERRORES_DE_TRANSICION
    })
      .annotate(ReglaDeAcceso, SU_ETAPA)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("observar", "/certifier/stages/:id/observe", {
      params: { id: Cuid },
      payload: ObservarEtapa,
      success: EtapaAnclada.pipe(HttpApiSchema.status(201)),
      error: ERRORES_DE_TRANSICION
    })
      .annotate(ReglaDeAcceso, SU_ETAPA)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("certificados", "/certifier/certificates", {
      query: PorCursor,
      success: PaginaDeCertificados
    })
      .annotate(OpenApi.Transform, queryConSuTipo(PorCursor))
      .annotate(ReglaDeAcceso, con({ scopeEnQuery: "Stage.certifiedById = usuario" }))
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("invitaciones", "/certifier/invitations", {
      success: Schema.Array(InvitacionACertificar)
    })
      .annotate(ReglaDeAcceso, con({ scopeEnQuery: "CertifierInvitation.certifierId = usuario" }))
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(responder("aceptar", "/certifier/invitations/:id/accept"))
  .add(responder("rechazar", "/certifier/invitations/:id/decline"))
  .middleware(Autorizacion)
  .annotate(HttpApi.PayloadParseOptions, { errors: "all", onExcessProperty: "error" }) {}
