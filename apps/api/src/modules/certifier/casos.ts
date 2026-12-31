import { MAQUINA_INVITACION } from "@plataforma/shared";
import { DateTime, Effect } from "effect";
import { createId } from "../../db/id.js";
import type { UserRole } from "../../db/types.js";
import { listarInvitacionesACertificar } from "../../domain/certifier-invitation.js";
import { politicaVisible } from "../../domain/politica-visible.js";
import { reconciliarAlLeer } from "../../domain/reconcile.js";
import { auditDonde } from "../../platform/audit.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import { proyectosDe } from "../../routes/_shared.js";
import * as q from "./queries.js";
import { conteoPorEstado } from "./rules.js";

type Usuario = { id: string; role: UserRole };

export const kpis = (usuario: Usuario) =>
  consulta((k) => q.estados(k, proyectosDe(usuario))).pipe(Effect.map(conteoPorEstado));

export const asignaciones = (usuario: Usuario) =>
  consulta((k) => q.asignaciones(k, proyectosDe(usuario)));

export const etapa = Effect.fnUntraced(function* (id: string) {
  yield* Db.use((db) => reconciliarAlLeer({ projectIds: q.proyectoDe(db.kysely, id) }));
  const { signers, deadline, ...vista } = yield* consulta((k) => q.etapa(k, id));
  return { ...vista, policy: politicaVisible({ signers, deadline }) };
});

export const certificados = Effect.fnUntraced(function* (input: {
  usuario: Usuario;
  limit: number;
  cursor: string | undefined;
}) {
  yield* reconciliarAlLeer({ projectIds: proyectosDe(input.usuario) });
  const items = yield* consulta((k) =>
    q.certificados(k, { certifierId: input.usuario.id, limit: input.limit, cursor: input.cursor })
  );
  return { items, nextCursor: items.at(-1)?.certifiedAt?.toISOString() ?? null };
});

export const invitaciones = (certifierId: string) =>
  Effect.promise(() => listarInvitacionesACertificar({ certifierId, soloPendientes: true }));

const laInvitacion = (id: string) =>
  Effect.map(
    Effect.promise(() => listarInvitacionesACertificar({ id })),
    ([invitacion]) => invitacion!
  );

const yaRespondida = Effect.fnUntraced(function* (id: string) {
  const { status } = yield* laInvitacion(id);
  return yield* new ERRORES.INVITATION_NOT_PENDING({ message: `Invitation already ${status}` });
});

// Un solo lote (SPEC-618): el `UPDATE` reclama la invitación, el audit entra solo si la reclamó y el
// miembro, solo si ese audit existe. Dos respuestas a la vez dan un ganador y un 409.
export const aceptar = Effect.fnUntraced(function* (input: { id: string; actorId: string }) {
  const db = yield* Db;
  const respondedAt = yield* DateTime.nowAsDate;
  const auditId = createId();
  const [reclamada] = yield* db.enLote(
    db
      .transicionar("CertifierInvitation", input.id, MAQUINA_INVITACION.aceptar, { respondedAt })
      .returning("id"),
    auditDonde(
      db.kysely,
      {
        actorUserId: input.actorId,
        action: "ACCEPT_CERTIFIER_INVITATION",
        entityType: "CertifierInvitation",
        entityId: input.id,
        metadata: { membershipRole: "verifier" }
      },
      q.laAnteriorCambio,
      auditId
    ),
    q.sumarComoVerifier(db.kysely, { invitacionId: input.id, auditId, createdAt: respondedAt })
  );
  if (reclamada.length === 0) return yield* yaRespondida(input.id);
  return yield* laInvitacion(input.id);
});

export const rechazar = Effect.fnUntraced(function* (input: { id: string; actorId: string }) {
  const db = yield* Db;
  const audit = yield* Audit;
  const respondedAt = yield* DateTime.nowAsDate;
  const [reclamada] = yield* db.enLote(
    db
      .transicionar("CertifierInvitation", input.id, MAQUINA_INVITACION.rechazar, { respondedAt })
      .returning("id"),
    audit.siGano({
      actorUserId: input.actorId,
      action: "DECLINE_CERTIFIER_INVITATION",
      entityType: "CertifierInvitation",
      entityId: input.id,
      metadata: {}
    })
  );
  if (reclamada.length === 0) return yield* yaRespondida(input.id);
  return yield* laInvitacion(input.id);
});
