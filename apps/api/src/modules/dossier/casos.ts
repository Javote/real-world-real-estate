import { randomBytes } from "node:crypto";
import type {
  Dossier,
  DossierId,
  DossierShare,
  NotaryKpis,
  PendingDossier,
  PublicDossier
} from "@plataforma/shared";
import type { Esquemas } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { Anchor } from "../../platform/servicios/anchor.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES, type ErrorDeApi } from "../../platform/servicios/errores.js";
import { Notify } from "../../platform/servicios/notify.js";
import { firmasQueVerifican } from "../../platform/webauthn.js";
import { renderTextPdf } from "../../utils/pdf.js";
import * as q from "./queries.js";
import {
  artefactosDe,
  commitmentDeFirma,
  completitud,
  esperaAlNotary,
  estadoVigente,
  type Insumos,
  insumosAlFirmar,
  masterHashDe
} from "./rules.js";

const COLA_MAXIMA = 50;

const reconciliar = (referenceId: string) =>
  Anchor.use((anchor) => anchor.reconciliar(referenceId));

// Ninguna lectura escribe el dossier (SPEC-615, decisión 2): el hash y el estado vigentes se calculan
// acá. La firma es lo único que fija el `masterHash`.
const compilado = Effect.fnUntraced(function* (
  fila: q.FilaDeDossier,
  insumos: Insumos
): Effect.fn.Return<Dossier, never, Db | Anchor> {
  const firmado = fila.status === "signed";
  // Firmar siempre escribe `signedAt`.
  const artefactos = artefactosDe(firmado ? insumosAlFirmar(insumos, fila.signedAt!) : insumos);
  const hashActual = masterHashDe(artefactos);

  if (firmado) yield* reconciliar(fila.id);
  const [firma, firmasDeSubida] = yield* Effect.all(
    [
      firmado ? consulta((k) => q.eventoDeFirma(k, fila.id)) : Effect.succeed(undefined),
      consulta((k) => firmasQueVerifican(k, fila.projectId))
    ],
    { concurrency: "unbounded" }
  );

  return {
    id: fila.id,
    unitId: fila.unitId,
    unitReference: fila.unitReference,
    projectId: fila.projectId,
    projectName: fila.projectName,
    masterHash: firmado ? fila.masterHash : hashActual,
    compiledAt: firmado ? new Date(fila.compiledAt) : yield* DateTime.nowAsDate,
    status: estadoVigente(fila, hashActual),
    artifacts: artefactos.map((a) => ({
      ...a,
      uploadSignature: firmasDeSubida.get(a.referenceId) ?? null
    })),
    completeness: completitud(artefactos),
    signatureTxid: firma?.txid ?? null,
    signedAt: fila.signedAt ? new Date(fila.signedAt) : null,
    rejectionNote: fila.rejectionNote
  };
});

const insumosDeUna = (fila: q.FilaDeDossier) =>
  consulta((k) => q.insumosDe(k, [fila])).pipe(Effect.map((insumos) => insumos.get(fila.unitId)!));

const leer = Effect.fnUntraced(function* (
  fila: q.FilaDeDossier | undefined
): Effect.fn.Return<Dossier, ErrorDeApi<"NOT_FOUND">, Db | Anchor> {
  if (!fila) return yield* new ERRORES.NOT_FOUND();
  return yield* compilado(fila, yield* insumosDeUna(fila));
});

export const leerPorId = (dossierId: string) =>
  consulta((k) => q.dossierPorId(k, dossierId)).pipe(Effect.flatMap(leer));

export const leerDeLaUnidad = (unitId: string) =>
  consulta((k) => q.dossierDeLaUnidad(k, unitId)).pipe(Effect.flatMap(leer));

export const leerPublico = (shareToken: string) =>
  consulta((k) => q.dossierPorToken(k, shareToken)).pipe(
    Effect.flatMap(leer),
    Effect.map(
      (d): PublicDossier => ({
        unitReference: d.unitReference,
        projectName: d.projectName,
        masterHash: d.masterHash,
        compiledAt: d.compiledAt,
        status: d.status,
        completeness: d.completeness,
        signatureTxid: d.signatureTxid,
        signedAt: d.signedAt,
        artifacts: d.artifacts
      })
    )
  );

/**
 * Los que esperan al notary. Un `compiled` espera siempre: el hash vigente solo hace falta para los
 * `rejected`, que vuelven si cambió, y se calcula en lote para todos.
 */
const esperandoAlNotary = (filas: q.FilaDeDossier[]) =>
  consulta((k) =>
    q.insumosDe(
      k,
      filas.filter((f) => f.status === "rejected")
    )
  ).pipe(
    Effect.map((insumos) =>
      filas.filter((f) => {
        const suyos = insumos.get(f.unitId);
        return !suyos || esperaAlNotary(f, masterHashDe(artefactosDe(suyos)));
      })
    )
  );

export const cola = Effect.fnUntraced(function* (): Effect.fn.Return<PendingDossier[], never, Db> {
  const candidatos = yield* consulta(q.candidatosALaCola);
  const pendientes = (yield* esperandoAlNotary(candidatos)).slice(0, COLA_MAXIMA);
  const insumos = yield* consulta((k) => q.insumosDe(k, pendientes));
  return pendientes.map((fila) => ({
    dossierId: fila.id,
    unitLabel: fila.unitReference,
    investorName: fila.investorName ?? fila.unitReference,
    completeness: completitud(artefactosDe(insumos.get(fila.unitId)!))
  }));
});

export const kpis = Effect.fnUntraced(function* (
  notaryId: string | null
): Effect.fn.Return<NotaryKpis, never, Db> {
  const [candidatos, firmadosTodos, firmadosPropios] = yield* Effect.all(
    [
      consulta(q.candidatosALaCola),
      consulta((k) => q.firmadosPorNotary(k, null)),
      notaryId ? consulta((k) => q.firmadosPorNotary(k, notaryId)) : Effect.succeed(null)
    ],
    { concurrency: "unbounded" }
  );
  const pendientes = (yield* esperandoAlNotary(candidatos)).length;

  return {
    pendingDossiers: pendientes,
    verified: firmadosTodos + candidatos.length - pendientes,
    signed: firmadosPropios ?? firmadosTodos,
    // Un dossier por unidad (índice único de `Dossier.unitId`).
    unitsUnderReview: pendientes
  };
});

export const firmasDe = (filtro: {
  limit: number;
  cursor: string | undefined;
  signedById: string | null;
}) =>
  consulta((k) => q.firmas(k, filtro)).pipe(
    Effect.map((filas) => {
      const items = filas.map((f) => ({
        dossierId: f.dossierId,
        unitReference: f.unitReference,
        projectName: f.projectName,
        masterHash: f.masterHash,
        signatureTxid: f.signatureTxid,
        // Firmar siempre escribe `signedAt`, y la consulta filtra `status = "signed"`.
        signedAt: new Date(f.signedAt!),
        status: "signed" as const
      }));
      return { items, nextCursor: items.at(-1)?.signedAt.toISOString() ?? null };
    })
  );

type Firma = { status: 200 | 201; body: typeof Esquemas.FirmaDelDossier.Type };

const firmaExistente = Effect.fnUntraced(function* (
  dossierId: DossierId,
  masterHash: string
): Effect.fn.Return<Firma, never, Db | Anchor> {
  // Una firma cuyo anclaje quedó sin salir se reancla al repetirla (H10).
  yield* Anchor.use((anchor) => anchor.reanclarDe("DOSSIER_SIGNATURE", dossierId));
  yield* reconciliar(dossierId);
  const anchor = yield* consulta((k) => q.eventoDeFirma(k, dossierId));
  return { status: 200, body: { dossierId, masterHash, ...(anchor && { anchor }) } };
});

export const firmar = Effect.fnUntraced(function* (input: {
  dossierId: string;
  notaryId: string;
  masterHash: string;
}): Effect.fn.Return<
  Firma,
  ErrorDeApi<"NOT_FOUND" | "DOSSIER_CHANGED" | "DOSSIER_NOT_SIGNABLE">,
  Db | Audit | Notify | Anchor
> {
  const db = yield* Db;
  const audit = yield* Audit;
  const avisos = yield* Notify;
  const anchor = yield* Anchor;
  const fila = yield* db.consulta((k) => q.dossierPorId(k, input.dossierId));
  if (!fila) return yield* new ERRORES.NOT_FOUND();
  // Repetir la firma de lo que se vio devuelve la que existe; si se firmó otra cosa, no es lo que vio.
  if (fila.status === "signed") {
    if (fila.masterHash !== input.masterHash) return yield* new ERRORES.DOSSIER_CHANGED();
    return yield* firmaExistente(fila.id, fila.masterHash);
  }

  const masterHash = masterHashDe(artefactosDe(yield* insumosDeUna(fila)));
  if (masterHash !== input.masterHash) return yield* new ERRORES.DOSSIER_CHANGED();
  if (!esperaAlNotary(fila, masterHash)) return yield* new ERRORES.DOSSIER_NOT_SIGNABLE();

  const ahora = yield* DateTime.nowAsDate;
  const firmado = yield* db.anclarConReclamo({
    reclamar: db.consulta((k) =>
      q.reclamarFirma(k, { dossierId: fila.id, masterHash, notaryId: input.notaryId, ahora })
    ),
    anclar: () =>
      anchor.anclar({
        projectId: fila.projectId,
        eventType: "DOSSIER_SIGNATURE",
        commitment: commitmentDeFirma({ dossierId: fila.id, masterHash, signedAt: ahora }),
        reference: fila.id
      })
  });

  if (!firmado) {
    const actual = yield* db.consulta((k) => q.dossierPorId(k, fila.id));
    if (actual?.status === "signed") return yield* firmaExistente(fila.id, actual.masterHash);
    return yield* new ERRORES.DOSSIER_NOT_SIGNABLE();
  }

  yield* db.enLote(
    audit.fila({
      actorUserId: input.notaryId,
      action: "SIGN_DOSSIER",
      entityType: "Dossier",
      entityId: fila.id,
      metadata: { masterHash, txid: firmado.evento.txid }
    }),
    ...(fila.investorId
      ? [
          avisos.fila({
            userId: fila.investorId,
            category: "signature",
            titleKey: "notifications.dossier.signed",
            params: { unitReference: fila.unitReference },
            unitId: fila.unitId
          })
        ]
      : [])
  );

  return {
    status: 201,
    body: { dossierId: fila.id, masterHash, signedAt: ahora, anchor: firmado.evento }
  };
});

export const rechazar = Effect.fnUntraced(function* (input: {
  dossierId: string;
  notaryId: string;
  nota: string;
  masterHash: string;
}): Effect.fn.Return<
  { dossierId: string; status: "rejected" },
  ErrorDeApi<"NOT_FOUND" | "DOSSIER_CHANGED" | "DOSSIER_SIGNED" | "DOSSIER_NOT_REJECTABLE">,
  Db | Audit | Notify
> {
  const db = yield* Db;
  const audit = yield* Audit;
  const avisos = yield* Notify;
  const fila = yield* db.consulta((k) => q.dossierPorId(k, input.dossierId));
  if (!fila) return yield* new ERRORES.NOT_FOUND();
  if (fila.status === "signed") return yield* new ERRORES.DOSSIER_SIGNED();

  const masterHash = masterHashDe(artefactosDe(yield* insumosDeUna(fila)));
  if (masterHash !== input.masterHash) return yield* new ERRORES.DOSSIER_CHANGED();
  if (!esperaAlNotary(fila, masterHash)) return yield* new ERRORES.DOSSIER_NOT_REJECTABLE();

  // Un lote: el reclamo, su audit y el aviso al investor, los dos solo si el reclamo ganó.
  const [reclamado] = yield* db.enLote(
    q.reclamarRechazo(db.kysely, { dossierId: fila.id, masterHash, nota: input.nota }),
    audit.siGano({
      actorUserId: input.notaryId,
      action: "REJECT_DOSSIER",
      entityType: "Dossier",
      entityId: fila.id,
      metadata: { note: input.nota }
    }),
    ...(fila.investorId
      ? [
          avisos.siGano({
            userId: fila.investorId,
            category: "signature",
            titleKey: "notifications.dossier.rejected",
            unitId: fila.unitId
          })
        ]
      : [])
  );

  if (reclamado.length === 0) {
    const actual = yield* db.consulta((k) => q.dossierPorId(k, fila.id));
    return yield* actual?.status === "signed"
      ? new ERRORES.DOSSIER_SIGNED()
      : new ERRORES.DOSSIER_NOT_REJECTABLE();
  }
  return { dossierId: fila.id, status: "rejected" };
});

export const compartir = Effect.fnUntraced(function* (input: {
  unitId: string;
  actorId: string;
}): Effect.fn.Return<DossierShare, ErrorDeApi<"NOT_FOUND">, Db | Audit | Anchor> {
  const db = yield* Db;
  const audit = yield* Audit;
  const fila = yield* db.consulta((k) => q.dossierDeLaUnidad(k, input.unitId));
  if (!fila) return yield* new ERRORES.NOT_FOUND();
  const dossier = yield* compilado(fila, yield* insumosDeUna(fila));

  let token = fila.shareToken;
  if (!token) {
    const nuevo = randomBytes(32).toString("hex");
    const [reclamado] = yield* db.enLote(
      q.reclamarToken(db.kysely, fila.id, nuevo),
      audit.siGano({
        actorUserId: input.actorId,
        action: "SHARE_DOSSIER",
        entityType: "Dossier",
        entityId: fila.id
      })
    );
    token =
      reclamado.length > 0
        ? nuevo
        : (yield* db.consulta((k) => q.dossierPorId(k, fila.id)))!.shareToken!;
  }

  return {
    shareToken: token,
    path: `/api/v1/public/dossier/${token}`,
    masterHash: dossier.masterHash
  };
});

export const exportar = Effect.fnUntraced(function* (input: {
  unitId: string;
  actorId: string;
}): Effect.fn.Return<
  { nombreArchivo: string; pdf: Buffer },
  ErrorDeApi<"NOT_FOUND">,
  Db | Audit | Anchor
> {
  const d = yield* leerDeLaUnidad(input.unitId);

  const pdf = renderTextPdf([
    "PropNexus - Proof dossier",
    "",
    `Project:      ${d.projectName}`,
    `Unit:         ${d.unitReference}`,
    `Compiled at:  ${d.compiledAt.toISOString()}`,
    `Status:       ${d.status}`,
    `Master hash:  ${d.masterHash}`,
    `Notary TXID:  ${d.signatureTxid ?? "(pending)"}`,
    `Completeness: ${d.completeness}% of artifacts have an on-chain reference`,
    "",
    "This document asserts only that these hashes were registered at these times,",
    "that whoever uploaded an artifact signed its hash with a passkey, where a signer is shown,",
    "and, where a signature TXID is present, that a notary attested to reviewing them.",
    "It certifies nothing about the construction itself.",
    "",
    "Artifacts",
    "---------",
    ...d.artifacts.flatMap((a) => [
      `[${a.kind}] ${a.label}`,
      `  sha256: ${a.sha256 ?? "(none)"}`,
      `  txid:   ${a.txid ?? "(pending)"}`,
      ...(a.uploadSignature
        ? [`  signed: by ${a.uploadSignature.role} on ${a.uploadSignature.signedAt.toISOString()}`]
        : [])
    ])
  ]);

  // Exportar no cambia el dossier, pero queda en el audit log quién se llevó qué hash.
  yield* (yield* Audit).registrar({
    actorUserId: input.actorId,
    action: "EXPORT_DOSSIER",
    entityType: "Dossier",
    entityId: d.id,
    metadata: { masterHash: d.masterHash }
  });

  return { nombreArchivo: `dossier-${d.unitReference.replace(/[^\w.-]/g, "_")}.pdf`, pdf };
});
