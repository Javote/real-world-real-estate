import type { MembershipRole } from "@plataforma/shared";
import { type Esquemas, NoEncontradoPorElGuard } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { createId } from "../../db/id.js";
import type { UserRole } from "../../db/types.js";
import { listarInvitacionesACertificar } from "../../domain/certifier-invitation.js";
import { agregadosDeProyectos } from "../../domain/project-aggregates.js";
import { reconciliarAlLeer } from "../../domain/reconcile.js";
import { entorno } from "../../platform/config.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import { siChoca } from "../../platform/servicios/restricciones.js";
import { conStages } from "../../routes/_shared.js";
import * as q from "./queries.js";
import { aniosEnActividad, conSuUsuario, porPiso } from "./rules.js";

type Usuario = { id: string; role: UserRole };

const noEncontrado = (message: string) => new NoEncontradoPorElGuard.Clase({ message });
const yaExiste = () => new ERRORES.RESOURCE_ALREADY_EXISTS();

export const listar = (filtro: typeof Esquemas.FiltroDeProyectos.Type, usuario: Usuario) =>
  consulta((k) => {
    const { proyectos, ids } = q.listado(k, filtro, usuario);
    return conStages(proyectos, ids);
  });

export const crear = Effect.fnUntraced(function* (input: {
  alta: typeof Esquemas.CrearProyecto.Type;
  actorId: string;
}) {
  if (!entorno().ALTA_DE_PROYECTOS) return yield* new ERRORES.PROJECT_CREATION_CLOSED();
  const db = yield* Db;
  const audit = yield* Audit;
  const id = createId();
  const [[proyecto]] = yield* db
    .enLote(
      q.insertar(db.kysely, { id, alta: input.alta, ahora: yield* DateTime.nowAsDate }),
      audit.fila({
        actorUserId: input.actorId,
        action: "CREATE_PROJECT",
        entityType: "Project",
        entityId: id
      })
    )
    .pipe(siChoca({ repetido: yaExiste }));
  return proyecto!;
});

export const detalle = Effect.fnUntraced(function* (id: string, usuario: Usuario) {
  const { miembros, ...proyecto } = yield* consulta((k) => q.detalle(k, id, usuario));
  return { ...proyecto, members: miembros.map(conSuUsuario) };
});

export const actualizar = Effect.fnUntraced(function* (input: {
  id: string;
  cambio: typeof Esquemas.ActualizarProyecto.Type;
  actorId: string;
}) {
  const db = yield* Db;
  const audit = yield* Audit;
  const { estimatedDelivery, ...cambio } = input.cambio;
  const [[proyecto]] = yield* db
    .enLote(
      q.actualizar(db.kysely, input.id, {
        ...cambio,
        ...(estimatedDelivery && { estimatedDelivery: new Date(estimatedDelivery) }),
        updatedAt: yield* DateTime.nowAsDate
      }),
      audit.siGano({
        actorUserId: input.actorId,
        action: "UPDATE_PROJECT",
        entityType: "Project",
        entityId: input.id
      })
    )
    .pipe(siChoca({ repetido: yaExiste }));
  if (!proyecto) return yield* noEncontrado("Project not found");
  return proyecto;
});

export const borrar = Effect.fnUntraced(function* (input: { id: string; actorId: string }) {
  const db = yield* Db;
  const audit = yield* Audit;
  yield* db.enLote(
    q.borrar(db.kysely, input.id),
    audit.siGano({
      actorUserId: input.actorId,
      action: "DELETE_PROJECT",
      entityType: "Project",
      entityId: input.id
    })
  );
});

export const miembros = (projectId: string, usuario: Usuario) =>
  consulta((k) => q.miembros(k, projectId, usuario).execute()).pipe(
    Effect.map((filas) => filas.map(conSuUsuario))
  );

export const agregarMiembro = Effect.fnUntraced(function* (input: {
  projectId: string;
  userId: string;
  membershipRole: MembershipRole;
  actorId: string;
}) {
  const db = yield* Db;
  const audit = yield* Audit;
  const { actorId, ...miembro } = input;
  const id = createId();
  const [[fila]] = yield* db
    .enLote(
      q.insertarMiembro(db.kysely, { id, ...miembro, createdAt: yield* DateTime.nowAsDate }),
      audit.fila({
        actorUserId: actorId,
        action: "ADD_PROJECT_MEMBER",
        entityType: "ProjectMember",
        entityId: id
      })
    )
    .pipe(
      siChoca({
        repetido: yaExiste,
        sinReferencia: () => new ERRORES.RELATED_RESOURCE_NOT_FOUND()
      })
    );
  return fila!;
});

export const invitarCertifier = Effect.fnUntraced(function* (input: {
  projectId: string;
  certifierId: string;
  actorId: string;
}) {
  const db = yield* Db;
  const audit = yield* Audit;
  const { proyecto, certifier, yaMiembro } = yield* db.consulta((k) =>
    q.paraInvitar(k, input.projectId, input.certifierId)
  );
  if (!proyecto) return yield* noEncontrado("Project not found");
  if (certifier?.role !== "verifier" || !certifier.isActive) {
    return yield* new ERRORES.CERTIFIER_NOT_ELIGIBLE();
  }
  if (yaMiembro) return yield* new ERRORES.ALREADY_MEMBER();

  const id = createId();
  yield* db
    .enLote(
      q.insertarInvitacion(db.kysely, {
        id,
        projectId: input.projectId,
        certifierId: input.certifierId,
        createdById: input.actorId,
        createdAt: yield* DateTime.nowAsDate
      }),
      audit.fila({
        actorUserId: input.actorId,
        action: "INVITE_CERTIFIER",
        entityType: "CertifierInvitation",
        entityId: id,
        metadata: { membershipRole: "verifier" }
      })
    )
    .pipe(
      siChoca({
        repetido: () => new ERRORES.INVITATION_ALREADY_PENDING(),
        sinReferencia: () => noEncontrado("Project or user not found")
      })
    );
  const [invitacion] = yield* Effect.promise(() => listarInvitacionesACertificar({ id }));
  return invitacion!;
});

export const invitacionesACertificar = (projectId: string) =>
  Effect.promise(() => listarInvitacionesACertificar({ projectId }));

export const documentos = Effect.fnUntraced(function* (projectId: string) {
  yield* reconciliarAlLeer({ projectId });
  const filas = yield* consulta((k) => q.documentos(k, projectId));
  // `OnChainEvent.status` es NOT NULL: si el `leftJoin` trajo TXID, trajo status.
  return filas.map((f) => ({
    ...f,
    anchorStatus: f.txid ? f.anchorStatus! : ("Pending" as const)
  }));
});

export const edificio = (projectId: string) =>
  consulta((k) => q.unidades(k, projectId)).pipe(Effect.map(porPiso));

export const developer = Effect.fnUntraced(function* (projectId: string) {
  const { organizacion, proyectos, ventas, agregadoDe } = yield* consulta(async (k) => {
    const suyos = q.proyectosDelDeveloper(k, projectId);
    const [perfil, agregadoDe] = await Promise.all([
      q.perfilDelDeveloper(k, projectId, suyos),
      agregadosDeProyectos(suyos)
    ]);
    return { ...perfil, agregadoDe };
  });
  if (!organizacion) return yield* noEncontrado("Project has no developer organization");

  const conAgregados = proyectos.map((p) => ({ ...p, ...agregadoDe(p.id) }));
  const previousProjects = conAgregados.filter((p) => p.status === "completed");
  return {
    organization: organizacion,
    stats: {
      projectsDelivered: previousProjects.length,
      unitsSold: Number(ventas.unidades),
      investors: Number(ventas.inversores),
      yearsInBusiness: aniosEnActividad(organizacion.foundedYear, yield* DateTime.nowAsDate)
    },
    previousProjects,
    activeProjects: conAgregados.filter((p) => p.status !== "completed")
  };
});
