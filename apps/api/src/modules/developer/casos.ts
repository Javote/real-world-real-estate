import { avanceDeEtapas } from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import { Effect } from "effect";
import type { UserRole } from "../../db/types.js";
import { anclarEvidenciaUnaVez } from "../../domain/anchoring.js";
import { paginaDelHistorial } from "../../domain/historial.js";
import { politicaVisible } from "../../domain/politica-visible.js";
import { agregadosDeProyectos } from "../../domain/project-aggregates.js";
import { reconciliarAlLeer } from "../../domain/reconcile.js";
import { geocodificador } from "../../lib/geocode.js";
import { auditScope } from "../../middlewares/auth.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import { proyectosDe } from "../../routes/_shared.js";
import * as q from "./queries.js";

type Usuario = { id: string; role: UserRole };

const losQueConstruye = (usuario: Usuario) => proyectosDe(usuario, ["developer"]);

export const proyectos = (usuario: Usuario) =>
  consulta(async () => {
    const suyos = losQueConstruye(usuario);
    const [filas, agregadoDe] = await Promise.all([q.enLista(suyos), agregadosDeProyectos(suyos)]);
    return filas.map((p) => ({ ...p, ...agregadoDe(p.id) }));
  });

export const proyecto = (id: string) => consulta((k) => q.detalle(k, id));

export const avance = (usuario: Usuario) =>
  consulta((k) => q.avance(k, losQueConstruye(usuario), usuario.id)).pipe(
    Effect.map((filas) =>
      filas.map(({ signers, deadline, ...f }) => ({
        ...f,
        policy: politicaVisible({ signers, deadline }),
        noticeIds: JSON.parse(f.noticeIds) as string[]
      }))
    )
  );

export const documentos = Effect.fnUntraced(function* (
  usuario: Usuario,
  status: (typeof Esquemas.FiltroDeDocumentos.Type)["status"]
) {
  const suyos = losQueConstruye(usuario);
  yield* reconciliarAlLeer({ projectIds: suyos });
  return yield* consulta((k) => q.documentos(k, suyos, status));
});

export const anclarDocumento = Effect.fnUntraced(function* (input: {
  evidenceId: string;
  actorId: string;
}) {
  const documento = yield* consulta((k) => q.documento(k, input.evidenceId));
  yield* reconciliarAlLeer({ evidenceId: documento.id });
  const { evento, nuevo } = yield* Effect.promise(() =>
    anclarEvidenciaUnaVez({
      projectId: documento.projectId,
      stageId: documento.stageId,
      evidenceId: documento.id,
      eventType: "DOCUMENT_ANCHOR",
      commitment: documento.sha256Hash,
      reference: documento.id
    })
  );
  if (nuevo) {
    yield* (yield* Audit).registrar({
      actorUserId: input.actorId,
      action: "ANCHOR_DOCUMENT",
      entityType: "Evidence",
      entityId: documento.id,
      metadata: { txid: evento.txid, status: evento.status }
    });
  }
  return { evento, nuevo };
});

export const historial = (usuario: Usuario, filtro: typeof Esquemas.FiltroDelHistorial.Type) =>
  Effect.promise(() =>
    paginaDelHistorial(filtro, (eb) => auditScope(eb, usuario.role, usuario.id, ["developer"]))
  );

export const kpis = Effect.fnUntraced(function* (usuario: Usuario) {
  const suyos = proyectosDe(usuario);
  const [totales] = yield* Effect.all(
    [consulta((k) => q.totales(k, suyos)), reconciliarAlLeer({ projectIds: suyos })],
    { concurrency: "unbounded" }
  );
  const anclados = yield* consulta((k) => q.evidenciaConfirmada(k, suyos));
  return {
    activeProjects: totales.proyectos.length,
    totalUnits: Number(totales.unidades.total),
    capitalRaisedMinorUnits: Number(totales.contratos.total),
    averageProgress: avanceDeEtapas(totales.etapas),
    verifiedDocuments: Number(anclados.total)
  };
});

export const geocodificar = (direccion: string) =>
  Effect.tryPromise({
    try: () => geocodificador.buscar(direccion),
    catch: () => new ERRORES.GEOCODER_UNAVAILABLE()
  });
