import path from "node:path";
import {
  EVIDENCE_MAX_FILE_BYTES,
  EVIDENCE_MAX_FILES,
  EVIDENCE_SIGNATURE_BYTES,
  type EvidenceMime,
  evidenciaSinAtribuir
} from "@plataforma/shared";
import {
  Esquemas,
  NingunArchivoAceptado,
  NoEncontradoPorElGuard,
  PedidoInvalido
} from "@plataforma/shared/http-api";
import { DateTime, Effect, Exit, Schema, type Stream } from "effect";
import type { Multipart } from "effect/http";
import { createId } from "../../db/id.js";
import { notifyProjectInvestors } from "../../domain/notify.js";
import { crearBundle, transitionStage } from "../../domain/stage-transition.js";
import { datosDeLaFoto, EXIF_BYTES } from "../../lib/exif.js";
import { leerCabecera, sha256DeArchivo } from "../../lib/storage.js";
import { codigoDeRestriccion } from "../../middlewares/errorHandler.js";
import { issuesDe } from "../../platform/issues.js";
import { type ArchivoRecibido, recibirArchivos } from "../../platform/recibir-archivos.js";
import { Anchor } from "../../platform/servicios/anchor.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import { Storage } from "../../platform/servicios/storage.js";
import { verificarFirmaDelLote } from "../../platform/webauthn.js";
import * as q from "./queries.js";
import * as reglas from "./rules.js";

type Subida = {
  projectId: string;
  stageId: string;
  actorId: string;
  partes: Stream.Stream<Multipart.Part, Multipart.MultipartError>;
};

/** El lote más grande que se acepta, con aire para los campos de texto y los headers de cada parte. */
export const TOPE_DE_LA_SUBIDA = EVIDENCE_MAX_FILES * EVIDENCE_MAX_FILE_BYTES + 1024 * 1024;

const etapaAbierta = Effect.fnUntraced(function* (projectId: string, stageId: string) {
  const etapa = yield* consulta((k) => q.etapaDelProyecto(k, stageId, projectId));
  if (!etapa) {
    return yield* new NoEncontradoPorElGuard.Clase({ message: "Stage does not belong to project" });
  }
  if (etapa.state === "Completed") return yield* new ERRORES.STAGE_ALREADY_COMPLETED();
  return etapa;
});

const camposDe = (campos: unknown) =>
  Schema.decodeUnknownEffect(Esquemas.CamposDeLaSubida)(campos, { errors: "all" }).pipe(
    Effect.mapError(
      (error) =>
        new PedidoInvalido.Clase({ message: "Input validation failed", issues: issuesDe(error) })
    )
  );

/** Un archivo en el storage. Si el pedido no llega a confirmarse, se borra al cerrar el scope. */
const alStorage = Effect.fnUntraced(function* (
  projectId: string,
  archivo: ArchivoRecibido,
  tipo: EvidenceMime,
  sha256: string
) {
  const storage = yield* Storage;
  const guardado = yield* Effect.acquireRelease(
    storage.guardar({
      localPath: path.resolve(archivo.ruta),
      key: `evidence/${projectId}/${archivo.nombreOpaco}`,
      contentType: tipo
    }),
    ({ storageRef }, salida) =>
      Exit.isSuccess(salida)
        ? Effect.void
        : storage
            .borrar(storageRef)
            .pipe(
              Effect.catchDefect((defecto) =>
                Effect.sync(() => console.error("[upload] no se pudo limpiar", defecto))
              )
            )
  );
  if (guardado.sha256 !== sha256) {
    return yield* Effect.die(
      new Error("El hash del archivo guardado no coincide con el del temporal")
    );
  }
  return guardado.storageRef;
});

/** Recibe los archivos, los valida, los guarda y los escribe en un solo lote: entran todos o ninguno. */
const confirmar = Effect.fnUntraced(function* ({ projectId, stageId, actorId, partes }: Subida) {
  const db = yield* Db;

  // Antes de recibir un byte: una etapa ajena o cerrada no hace subir el lote para nada.
  yield* etapaAbierta(projectId, stageId);
  const { archivos, campos, conservar } = yield* recibirArchivos(partes, {
    campo: "file",
    maxArchivos: EVIDENCE_MAX_FILES,
    maxBytes: EVIDENCE_MAX_FILE_BYTES
  }).pipe(Effect.interruptible);
  if (archivos.length === 0)
    return yield* new PedidoInvalido.Clase({ message: "File is required" });

  const datos = yield* camposDe(campos);
  const authoritative = datos.authoritative ?? false;
  const issuingAuthority = datos.issuingAuthority?.trim() || null;
  if (evidenciaSinAtribuir({ authoritative, issuingAuthority })) {
    return yield* new ERRORES.EVIDENCE_UNATTRIBUTED();
  }
  const etapa = yield* etapaAbierta(projectId, stageId);

  // La firma cubre todo lo que se mandó, en orden, también lo que después se rechace: es lo que
  // la persona aprobó subir (D-112).
  const hashes = yield* Effect.forEach(archivos, (a) =>
    Effect.promise(() => sha256DeArchivo(a.ruta))
  );
  const firma = yield* Effect.promise(() =>
    verificarFirmaDelLote({ userId: actorId, stageId, hashes, firmaJSON: datos.signature })
  );
  if (!firma) return yield* new ERRORES.EVIDENCE_UNSIGNED();

  const cabeceras = yield* Effect.forEach(archivos, (a) =>
    Effect.promise(() => leerCabecera(a.ruta, EVIDENCE_SIGNATURE_BYTES))
  );
  const existentes = yield* db.consulta((k) => q.hashesDeLaEtapa(k, stageId, hashes));
  const { aceptados, rechazados } = reglas.clasificar(
    archivos.map((archivo, i) => ({
      archivo,
      declarado: archivo.tipo,
      cabecera: cabeceras[i]!,
      sha256: hashes[i]!
    })),
    new Set(existentes.map((e) => e.sha256Hash))
  );
  if (aceptados.length === 0) return yield* new NingunArchivoAceptado({ rejected: rechazados });

  const ahora = yield* DateTime.nowAsDate;
  const filas = yield* Effect.forEach(
    aceptados,
    Effect.fnUntraced(function* ({ archivo, tipo, sha256 }) {
      const foto = datosDeLaFoto(
        yield* Effect.promise(() => leerCabecera(archivo.ruta, EXIF_BYTES)),
        tipo
      );
      return {
        id: createId(),
        projectId,
        stageId,
        uploadedById: actorId,
        evidenceType: datos.evidenceType,
        category: datos.category,
        authoritative,
        issuingAuthority,
        originalFilename: archivo.nombre,
        storedFilename: archivo.nombreOpaco,
        mimeType: tipo,
        sizeBytes: archivo.bytes,
        storagePath: yield* alStorage(projectId, archivo, tipo, sha256),
        sha256Hash: sha256,
        signatureId: firma.fila.id,
        ...foto,
        uploadedAt: ahora,
        createdAt: ahora,
        updatedAt: ahora
      };
    })
  );

  // Cada INSERT entra solo si la etapa sigue abierta: una subida tarda, y el certifier pudo cerrarla en
  // el medio (AUDITORIA-2026-12-01 H7).
  const [, , ...insertadas] = yield* db
    .enLote(
      q.insertarFirma(db.kysely, stageId, firma.fila),
      q.usarPasskey(db.kysely, firma.passkey, ahora),
      ...filas.map((fila) => q.insertarEvidencia(db.kysely, stageId, fila))
    )
    .pipe(
      Effect.catchDefect((defecto) => {
        if (codigoDeRestriccion(defecto) !== "SQLITE_CONSTRAINT_UNIQUE") return Effect.die(defecto);
        return Effect.fail(
          q.esEvidenciaRepetida(defecto)
            ? new ERRORES.EVIDENCE_ALREADY_IN_STAGE()
            : new ERRORES.RESOURCE_ALREADY_EXISTS()
        );
      })
    );
  if (insertadas.every((f) => f.length === 0)) return yield* new ERRORES.STAGE_ALREADY_COMPLETED();

  // En disco, lo guardado es el temporal mismo; en R2 es otra cosa, y el temporal sobra.
  for (const { storagePath } of filas) conservar(storagePath);
  return { etapa, ids: filas.map((f) => f.id), rechazados };
}, Effect.scoped);

/**
 * Un lote de evidencia firmado: los archivos, su acta, un solo anclaje, el aviso y el arranque de la
 * etapa. Quien corta solo frena la recepción: después, el lote se confirmaría sin sus archivos.
 */
export const subir = Effect.fnUntraced(function* (input: Subida) {
  const { projectId, stageId, actorId } = input;
  const { etapa, ids, rechazados } = yield* confirmar(input);

  const merkleRoot = yield* Effect.promise(() => crearBundle(etapa, actorId));
  const bundle = yield* consulta((k) => q.ultimoPaquete(k, stageId));
  const anchor = yield* (yield* Anchor).anclar({
    projectId,
    stageId,
    evidenceId: ids[0]!,
    eventType: "EVIDENCE_ANCHOR",
    commitment: bundle.commitmentHash,
    reference: bundle.id
  });
  const filas = yield* consulta((k) => q.visibles(k, ids));

  yield* Effect.promise(() =>
    notifyProjectInvestors(projectId, {
      category: "document",
      titleKey: "notifications.evidence.uploaded",
      params: { stageName: etapa.name }
    })
  );
  const audit = yield* Audit;
  yield* Effect.forEach(ids, (id) =>
    audit.registrar({
      actorUserId: actorId,
      action: "UPLOAD_STAGE_EVIDENCE",
      entityType: "Evidence",
      entityId: id,
      metadata: { bundleId: bundle.id, merkleRoot, txid: anchor.txid }
    })
  );

  // Si no arranca por el plazo o por el hilo, la evidencia entró igual: se informa, y la
  // reconciliación la retoma. Cualquier otro fallo es que otra request ya la movió.
  const arranque =
    etapa.state === "Pending"
      ? yield* Effect.promise(() =>
          transitionStage({
            stageId,
            to: "InProgress",
            actorUserId: actorId,
            auditAction: "STAGE_WORK_INITIATED"
          })
        )
      : null;

  return {
    evidences: ids.map((id) => filas.find((f) => f.id === id)!),
    rejected: rechazados,
    bundleId: bundle.id,
    merkleRoot: bundle.commitmentHash,
    anchor,
    stageStartBlocked: reglas.motivoSinArrancar(arranque)
  };
}, Effect.uninterruptible);
