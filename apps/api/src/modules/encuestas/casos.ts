import { randomBytes } from "node:crypto";
import type { NpsSummary } from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { createId } from "../../db/id.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES, type ErrorDeApi } from "../../platform/servicios/errores.js";
import { Notify } from "../../platform/servicios/notify.js";
import * as q from "./queries.js";
import { resumen as resumir } from "./rules.js";

/**
 * El disparo de D-104: la primera liberación de un contrato del investor le manda la encuesta, una
 * sola vez por proyecto. La notificación entra solo si la encuesta es nueva.
 */
export const enviarPorPrimeraLiberacion = Effect.fnUntraced(function* (destino: {
  investorId: string;
  projectId: string;
  unitId: string;
}): Effect.fn.Return<void, never, Db | Notify> {
  const db = yield* Db;
  const avisos = yield* Notify;
  const token = randomBytes(32).toString("hex");
  yield* db.enLote(
    q.crearSiNoHay(db.kysely, {
      id: createId(),
      investorId: destino.investorId,
      projectId: destino.projectId,
      triggerEventType: "FIRST_RELEASE",
      token,
      sentAt: yield* DateTime.nowAsDate
    }),
    avisos.siGano({
      userId: destino.investorId,
      category: "release",
      titleKey: "notifications.survey.nps",
      params: { surveyToken: token },
      unitId: destino.unitId
    })
  );
});

// El audit dice que respondió, no qué: el puntaje y el comentario son la respuesta, no el registro.
export const responder = Effect.fnUntraced(function* (input: {
  token: string;
  score: number;
  comment: string | undefined;
}): Effect.fn.Return<
  typeof Esquemas.EncuestaRespondida.Type,
  ErrorDeApi<"NOT_FOUND" | "SURVEY_ALREADY_ANSWERED">,
  Db | Audit
> {
  const db = yield* Db;
  const audit = yield* Audit;
  const encuesta = yield* db.consulta((k) => q.encuestaPorToken(k, input.token));
  if (!encuesta) return yield* new ERRORES.NOT_FOUND();
  if (encuesta.respondedAt !== null) return yield* new ERRORES.SURVEY_ALREADY_ANSWERED();

  const [[reclamada]] = yield* db.enLote(
    q.reclamarRespuesta(db.kysely, {
      token: input.token,
      score: input.score,
      comment: input.comment || null,
      respondedAt: yield* DateTime.nowAsDate
    }),
    audit.siGano({
      actorUserId: encuesta.investorId,
      action: "RESPOND_NPS_SURVEY",
      entityType: "NpsSurvey",
      entityId: encuesta.id
    })
  );
  // Otra respuesta con el mismo token ganó entre la lectura y el reclamo.
  if (!reclamada) return yield* new ERRORES.SURVEY_ALREADY_ANSWERED();
  return { respondedAt: new Date(reclamada.respondedAt!) };
});

export const resumen = (
  projectIds: readonly string[] | undefined
): Effect.Effect<NpsSummary, never, Db> =>
  consulta((k) => q.puntajes(k, projectIds)).pipe(Effect.map(resumir));
