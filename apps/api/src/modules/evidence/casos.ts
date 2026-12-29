import { EVIDENCE_UNATTRIBUTED, evidenciaSinAtribuir } from "@plataforma/shared";
import { type Esquemas, NoEncontradoPorElGuard, PedidoInvalido } from "@plataforma/shared/http-api";
import { DateTime, Effect } from "effect";
import { anclarEvidenciaUnaVez, reanclarVencidos } from "../../domain/anchoring.js";
import { avisarPlazos } from "../../domain/plazos.js";
import {
  hilosSospechosos,
  reconciliarAlLeer,
  reconciliarAnclajes,
  repararHilosSospechosos,
  retomarEtapasEnEspera
} from "../../domain/reconcile.js";
import { storage } from "../../lib/storage.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import { firmaDeLaEvidencia } from "../../platform/webauthn.js";
import * as q from "./queries.js";
import * as reglas from "./rules.js";

const noEncontrado = (message: string) => new NoEncontradoPorElGuard.Clase({ message });

export const detalle = (id: string) => consulta((k) => q.detalle(k, id));

/** El archivo como un stream de Node, con el tipo y el nombre del registro. */
export const descargar = Effect.fnUntraced(function* (id: string) {
  const evidencia = yield* consulta((k) => q.guardada(k, id));
  if (!(yield* Effect.promise(() => storage.exists(evidencia.storagePath)))) {
    return yield* noEncontrado("Stored file not found");
  }
  return {
    contenido: yield* Effect.promise(() => storage.read(evidencia.storagePath)),
    mimeType: evidencia.mimeType,
    nombre: evidencia.originalFilename
  };
});

export const actualizar = Effect.fnUntraced(function* (input: {
  id: string;
  cambio: typeof Esquemas.ActualizarEvidencia.Type;
  actorId: string;
}) {
  const db = yield* Db;
  const audit = yield* Audit;
  const cambio = reglas.conAutoridadNormalizada(input.cambio);
  const guardada = yield* db.consulta((k) => q.guardada(k, input.id));

  if (evidenciaSinAtribuir({ ...guardada, ...cambio })) {
    return yield* new PedidoInvalido.Clase({
      message: EVIDENCE_UNATTRIBUTED,
      codigo: EVIDENCE_UNATTRIBUTED
    });
  }
  const { stageId } = cambio;
  if (stageId) {
    const suya = yield* db.consulta((k) => q.etapaDelProyecto(k, stageId, guardada.projectId));
    if (!suya) {
      return yield* new PedidoInvalido.Clase({ message: "Stage does not belong to project" });
    }
    // La firma cubre la etapa (D-112): moverla la dejaría diciendo otra cosa que la que se aprobó.
    if (stageId !== guardada.stageId && guardada.signatureId) {
      return yield* new ERRORES.EVIDENCE_SIGNED();
    }
  }

  const [[fila]] = yield* db.enLote(
    q.actualizar(db.kysely, input.id, { ...cambio, updatedAt: yield* DateTime.nowAsDate }),
    audit.fila({
      actorUserId: input.actorId,
      action: "UPDATE_EVIDENCE",
      entityType: "Evidence",
      entityId: input.id
    })
  );
  return fila!;
});

/** El barrido de la cadena, en orden: lo que cada paso arregla lo cuenta el siguiente. */
export const reconciliar = Effect.fnUntraced(function* () {
  const reparados = yield* Effect.promise(() => repararHilosSospechosos());
  const retomadas = yield* Effect.promise(() => retomarEtapasEnEspera());
  const reanclados = yield* Effect.promise(() => reanclarVencidos());
  const resultado = yield* Effect.promise(() => reconciliarAnclajes());
  const sospechosos = yield* Effect.promise(() => hilosSospechosos());
  const avisosDePlazo = yield* Effect.promise(() => avisarPlazos());
  return { ...resultado, sospechosos, reparados, reanclados, retomadas, avisosDePlazo };
});

/** Ancla una evidencia una sola vez: si ya lo estaba, devuelve ese evento y no audita de nuevo. */
export const anclar = Effect.fnUntraced(function* (input: { id: string; actorId: string }) {
  const evidencia = yield* consulta((k) => q.guardada(k, input.id));
  yield* reconciliarAlLeer({ evidenceId: evidencia.id });
  const anclaje = yield* Effect.promise(() =>
    anclarEvidenciaUnaVez({
      projectId: evidencia.projectId,
      stageId: evidencia.stageId,
      evidenceId: evidencia.id,
      eventType: "EVIDENCE_ANCHOR",
      commitment: evidencia.sha256Hash,
      reference: evidencia.id
    })
  );
  if (anclaje.nuevo) {
    yield* (yield* Audit).registrar({
      actorUserId: input.actorId,
      action: "ANCHOR_EVIDENCE",
      entityType: "Evidence",
      entityId: evidencia.id,
      metadata: { txid: anclaje.evento.txid, status: anclaje.evento.status }
    });
  }
  return anclaje;
});

export const borrar = Effect.fnUntraced(function* (input: { id: string; actorId: string }) {
  const db = yield* Db;
  const audit = yield* Audit;
  const evidencia = yield* db.consulta((k) => q.paraBorrar(k, input.id));
  if (!evidencia) return yield* noEncontrado("Evidence not found");
  if (evidencia.enLaCadena) return yield* new ERRORES.EVIDENCE_ANCHORED();

  // Primero el archivo: si el storage falla, la fila queda y se puede reintentar.
  yield* Effect.promise(() => storage.remove(evidencia.storagePath));
  yield* db.enLote(
    q.borrar(db.kysely, input.id),
    audit.fila({
      actorUserId: input.actorId,
      action: "DELETE_EVIDENCE",
      entityType: "Evidence",
      entityId: input.id
    })
  );
});

export const prueba = Effect.fnUntraced(function* (input: { bundleId: string; fileHash: string }) {
  const paquete = yield* consulta((k) => q.paquete(k, input.bundleId));
  if (paquete.hojas.length === 0) return yield* noEncontrado("Bundle not found");
  const hoja = paquete.hojas.find((h) => h.sha256Hash === input.fileHash);
  const proof = reglas.caminoDe(
    paquete.hojas.map((h) => h.sha256Hash),
    input.fileHash
  );
  if (!hoja || !proof) return yield* noEncontrado("That hash is not part of this bundle");

  yield* reconciliarAlLeer({ projectId: paquete.projectId });
  const anclaje = yield* consulta((k) => q.anclajeEnElPaquete(k, hoja.evidenceId, input.bundleId));
  const signature = yield* Effect.promise(() => firmaDeLaEvidencia(hoja.evidenceId));
  const confirmado = anclaje.anchorStatus === "Confirmed";
  return {
    merkleRoot: paquete.commitmentHash,
    leaf: input.fileHash,
    proof,
    signerUserId: anclaje.signerUserId,
    signature,
    anchorStatus: anclaje.anchorStatus,
    txid: confirmado ? anclaje.txid : null,
    timestamp: confirmado ? anclaje.blockTimestamp : null
  };
});

export const archivos = (bundleId: string) => consulta((k) => q.archivosDelPaquete(k, bundleId));
