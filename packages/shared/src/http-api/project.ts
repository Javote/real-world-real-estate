import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard, ReglaDeAutorizacion } from "../contract/guard";
import { errorDeclarado } from "./errores";
import {
  ActualizarProyecto,
  AgregarMiembro,
  CrearProyecto,
  Cuid,
  DocumentoDelProyecto,
  EtapaAnclada,
  EtapaConHilo,
  EtapaDelProyecto,
  FiltroDeProyectos,
  InvitacionACertificar,
  InvitarCertifier,
  Miembro,
  MiembroConUsuario,
  PerfilDelDeveloper,
  PisoDelEdificio,
  Proyecto,
  ProyectoConDetalle,
  ProyectoConEtapas,
  ROLES
} from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

const MEMBRESIAS = ["developer", "buyer", "verifier"] as const;
const SOLO_ADMIN: Guard = { roles: ["admin"], acceso: "soloRol" };
const MIEMBROS: ReglaDeAutorizacion = {
  roles: [...ROLES],
  acceso: { proyecto: { param: "id" }, membresias: [...MEMBRESIAS] }
};

const YA_EXISTE = errorDeclarado("RESOURCE_ALREADY_EXISTS", "Resource already exists");
const ID = { params: { id: Cuid } };
const ETAPA = { params: { id: Cuid, stageId: Cuid } };

/** El proyecto: su alta por el admin, quiénes son parte, sus documentos y su obra. */
export class ProjectApi extends HttpApiGroup.make("project")
  .add(
    HttpApiEndpoint.get("listar", "/projects", {
      query: FiltroDeProyectos,
      success: Schema.Array(ProyectoConEtapas)
    })
      .annotate(ReglaDeAcceso, {
        roles: [...ROLES],
        acceso: { scopeEnQuery: "projectScope(cualquier membresía)" }
      })
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.post("crear", "/projects", {
      payload: CrearProyecto,
      success: Proyecto.pipe(HttpApiSchema.status(201)),
      error: [
        errorDeclarado("PROJECT_CREATION_CLOSED", "Project creation is closed for now"),
        YA_EXISTE
      ]
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("detalle", "/projects/:id", { ...ID, success: ProyectoConDetalle })
      .annotate(ReglaDeAcceso, MIEMBROS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.patch("actualizar", "/projects/:id", {
      ...ID,
      payload: ActualizarProyecto,
      success: Proyecto,
      error: YA_EXISTE
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.delete("borrar", "/projects/:id", { ...ID, success: HttpApiSchema.NoContent })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("miembros", "/projects/:id/members", {
      ...ID,
      success: Schema.Array(MiembroConUsuario)
    })
      .annotate(ReglaDeAcceso, MIEMBROS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.post("agregarMiembro", "/projects/:id/members", {
      ...ID,
      payload: AgregarMiembro,
      success: Miembro.pipe(HttpApiSchema.status(201)),
      error: [
        YA_EXISTE,
        errorDeclarado("RELATED_RESOURCE_NOT_FOUND", "A referenced resource does not exist")
      ]
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("invitarCertifier", "/projects/:id/certifier-invitations", {
      ...ID,
      payload: InvitarCertifier,
      success: InvitacionACertificar.pipe(HttpApiSchema.status(201)),
      error: [
        errorDeclarado("CERTIFIER_NOT_ELIGIBLE", "User is not an active certifier"),
        errorDeclarado("ALREADY_MEMBER", "Certifier is already a member of this project"),
        errorDeclarado(
          "INVITATION_ALREADY_PENDING",
          "Certifier already has a pending invitation for this project"
        )
      ]
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
      .annotate(HttpApi.PayloadParseOptions, { errors: "all", onExcessProperty: "error" })
  )
  .add(
    HttpApiEndpoint.get("invitacionesACertificar", "/projects/:id/certifier-invitations", {
      ...ID,
      success: Schema.Array(InvitacionACertificar)
    })
      .annotate(ReglaDeAcceso, SOLO_ADMIN)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.get("documentos", "/projects/:id/documents", {
      ...ID,
      success: Schema.Array(DocumentoDelProyecto)
    })
      .annotate(ReglaDeAcceso, MIEMBROS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("edificio", "/projects/:id/building-schematic", {
      ...ID,
      success: Schema.Array(PisoDelEdificio)
    })
      .annotate(ReglaDeAcceso, MIEMBROS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("developer", "/projects/:id/developer", {
      ...ID,
      success: PerfilDelDeveloper
    })
      .annotate(ReglaDeAcceso, MIEMBROS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("etapas", "/projects/:id/stages", {
      ...ID,
      success: Schema.Array(EtapaConHilo)
    })
      .annotate(ReglaDeAcceso, MIEMBROS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.get("etapa", "/projects/:id/stages/:stageId", {
      ...ETAPA,
      success: EtapaDelProyecto
    })
      .annotate(ReglaDeAcceso, MIEMBROS)
      .annotate(ClaseDeLaRuta, "lectura")
  )
  .add(
    HttpApiEndpoint.post("reintentarAnclaje", "/projects/:id/stages/:stageId/retry-anchor", {
      ...ETAPA,
      success: EtapaAnclada,
      error: [
        errorDeclarado(
          "STAGE_ALREADY_ADVANCED",
          "Stage already advanced without a thread — no honest retroactive mint"
        ),
        errorDeclarado("THREAD_ALREADY_OPEN", "Thread already open and up to date"),
        errorDeclarado(
          "STAGE_THREAD_BEHIND",
          "The on-chain thread is behind the registry; retry in a moment"
        ),
        errorDeclarado(
          "THREAD_ALREADY_ON_CHAIN",
          "The chain already has a live thread for this stage"
        ),
        errorDeclarado("STAGE_CREATED_EVENT_NOT_FOUND", "No creation event to retry for this stage")
      ]
    })
      .annotate(ReglaDeAcceso, { roles: ["admin"], acceso: MIEMBROS.acceso })
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion) {}
