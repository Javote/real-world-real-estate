import path from "node:path";
import {
  detectarTipoDeEvidencia,
  EVIDENCE_MAX_FILE_BYTES,
  EVIDENCE_SIGNATURE_BYTES
} from "@plataforma/shared";
import { PedidoInvalido } from "@plataforma/shared/http-api";
import { DateTime, Effect, type Stream } from "effect";
import type { Multipart } from "effect/http";
import { createId } from "../../db/id.js";
import { type AnclajeInput, declararSiGano } from "../../domain/anchoring.js";
import { leerCabecera, sha256DeArchivo } from "../../lib/storage.js";
import { recibirArchivos } from "../../platform/recibir-archivos.js";
import { Anchor } from "../../platform/servicios/anchor.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import { guardarSiSale, Storage } from "../../platform/servicios/storage.js";
import * as q from "./queries.js";
import { commitmentDelContrato } from "./rules.js";

const PDF = "application/pdf";

/**
 * Guarda el PDF firmado con su hash. Reemplaza al vigente hasta que el comprador lo confirma, y el
 * anterior queda. Subir otra vez el mismo archivo no escribe nada.
 */
export const subirDocumento = Effect.fnUntraced(
  function* (input: {
    contractId: string;
    actorId: string;
    partes: Stream.Stream<Multipart.Part, Multipart.MultipartError>;
  }) {
    const { contractId, actorId } = input;
    const db = yield* Db;
    const audit = yield* Audit;

    // Antes de recibir un byte: uno confirmado no hace subir el archivo para nada.
    const actual = yield* db.consulta((k) => q.vigente(k, contractId));
    if (actual?.confirmedAt) return yield* new ERRORES.CONTRACT_DOCUMENT_CONFIRMED();

    const { archivos, conservar } = yield* recibirArchivos(input.partes, {
      campo: "file",
      maxArchivos: 1,
      maxBytes: EVIDENCE_MAX_FILE_BYTES
    }).pipe(Effect.interruptible);
    const [archivo] = archivos;
    if (!archivo) return yield* new PedidoInvalido.Clase({ message: "File is required" });

    const tipo = detectarTipoDeEvidencia(
      yield* Effect.promise(() => leerCabecera(archivo.ruta, EVIDENCE_SIGNATURE_BYTES))
    );
    if (tipo !== PDF || archivo.tipo !== PDF) return yield* new ERRORES.UNSUPPORTED_FILE_TYPE();

    const sha256Hash = yield* Effect.promise(() => sha256DeArchivo(archivo.ruta));
    if (actual?.sha256Hash === sha256Hash) {
      return { sha256Hash, uploadedAt: actual.uploadedAt, confirmedAt: null, txid: null };
    }

    const guardado = yield* guardarSiSale(
      {
        localPath: path.resolve(archivo.ruta),
        key: `contracts/${contractId}/${archivo.nombreOpaco}`,
        contentType: PDF
      },
      "[contrato] no se pudo limpiar"
    );
    if (guardado.sha256 !== sha256Hash) {
      return yield* Effect.die(
        new Error("El hash del contrato guardado no coincide con el del temporal")
      );
    }

    const ahora = yield* DateTime.nowAsDate;
    const [, [documento]] = yield* db.enLote(
      q.reemplazarVigente(db.kysely, contractId, ahora),
      q.insertar(db.kysely, {
        id: createId(),
        contractId,
        uploadedById: actorId,
        storagePath: guardado.storageRef,
        sha256Hash,
        sizeBytes: archivo.bytes,
        uploadedAt: ahora
      }),
      audit.siGano({
        actorUserId: actorId,
        action: "UPLOAD_CONTRACT_DOCUMENT",
        entityType: "Contract",
        entityId: contractId,
        metadata: { sha256Hash }
      })
    );
    if (!documento) return yield* new ERRORES.CONTRACT_DOCUMENT_CONFIRMED();

    // En disco, lo guardado es el temporal mismo; en R2 es otra cosa, y el temporal sobra.
    conservar(guardado.storageRef);
    return { ...documento, txid: null };
  },
  Effect.scoped,
  Effect.uninterruptible
);

export const documento = Effect.fnUntraced(function* (contractId: string) {
  const storage = yield* Storage;
  const actual = yield* consulta((k) => q.vigente(k, contractId));
  if (!actual || !(yield* storage.existe(actual.storagePath))) {
    return yield* new ERRORES.NOT_FOUND();
  }
  return yield* storage.leer(actual.storagePath);
});

/**
 * El comprador dice que ese es su contrato. Desde ahí el archivo no cambia, y se ancla. Si el anclaje falla,
 * la confirmación vale igual y queda "Pendiente": lo retoma el barrido, o repetirla.
 */
export const confirmarDocumento = Effect.fnUntraced(function* (input: {
  contractId: string;
  actorId: string;
  sha256Hash: string;
}) {
  const { contractId, actorId, sha256Hash } = input;
  const db = yield* Db;
  const audit = yield* Audit;
  const anchor = yield* Anchor;
  const { projectId, ...pactado } = yield* db.consulta((k) => q.loPactado(k, contractId));
  const anclaje: AnclajeInput = {
    projectId,
    eventType: "CONTRACT_DOCUMENT",
    commitment: commitmentDelContrato({ contractId, sha256Hash, ...pactado }),
    reference: contractId
  };
  const [[confirmado], [evento]] = yield* db.enLote(
    q.confirmar(db.kysely, contractId, sha256Hash, yield* DateTime.nowAsDate),
    declararSiGano(db.kysely, anclaje),
    audit.siGano({
      actorUserId: actorId,
      action: "CONFIRM_CONTRACT_DOCUMENT",
      entityType: "Contract",
      entityId: contractId,
      metadata: { sha256Hash }
    })
  );
  if (confirmado && evento) {
    const { txid } = yield* anchor.enviar(evento, anclaje);
    return { ...confirmado, txid };
  }

  yield* anchor.reanclarDe("CONTRACT_DOCUMENT", contractId);
  const actual = yield* db.consulta((k) => q.vigente(k, contractId));
  if (!actual) return yield* new ERRORES.NOT_FOUND();
  if (actual.sha256Hash !== sha256Hash) return yield* new ERRORES.CONTRACT_DOCUMENT_CHANGED();
  const { uploadedAt, confirmedAt, txid } = actual;
  return { sha256Hash, uploadedAt, confirmedAt, txid };
});
