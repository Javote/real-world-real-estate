import path from "node:path";
import {
  detectarTipoDePortada,
  EVIDENCE_SIGNATURE_BYTES,
  PROJECT_COVER_MAX_FILE_BYTES
} from "@plataforma/shared";
import { PedidoInvalido } from "@plataforma/shared/http-api";
import { DateTime, Effect, type Stream } from "effect";
import type { Multipart } from "effect/http";
import { leerCabecera } from "../../lib/storage.js";
import { recibirArchivos } from "../../platform/recibir-archivos.js";
import { Audit } from "../../platform/servicios/audit.js";
import { consulta, Db } from "../../platform/servicios/db.js";
import { ERRORES } from "../../platform/servicios/errores.js";
import { guardarSiSale, Storage } from "../../platform/servicios/storage.js";
import * as q from "./queries.js";

/** Reemplaza la portada. Quien corta solo frena la recepción, como en la subida de evidencia. */
export const cargar = Effect.fnUntraced(
  function* (input: {
    projectId: string;
    actorId: string;
    partes: Stream.Stream<Multipart.Part, Multipart.MultipartError>;
  }) {
    const { projectId, actorId } = input;
    const db = yield* Db;
    const audit = yield* Audit;
    const { archivos, conservar } = yield* recibirArchivos(input.partes, {
      campo: "file",
      maxArchivos: 1,
      maxBytes: PROJECT_COVER_MAX_FILE_BYTES
    }).pipe(Effect.interruptible);
    const [archivo] = archivos;
    if (!archivo) return yield* new PedidoInvalido.Clase({ message: "File is required" });

    const tipo = detectarTipoDePortada(
      yield* Effect.promise(() => leerCabecera(archivo.ruta, EVIDENCE_SIGNATURE_BYTES))
    );
    if (tipo === null || tipo !== archivo.tipo) return yield* new ERRORES.UNSUPPORTED_FILE_TYPE();

    const anterior = yield* db.consulta((k) => q.portadaDe(k, projectId));
    const { storageRef } = yield* guardarSiSale(
      {
        localPath: path.resolve(archivo.ruta),
        key: `project-cover/${projectId}/${archivo.nombreOpaco}`,
        contentType: tipo
      },
      "[portada] no se pudo limpiar"
    );

    const ahora = yield* DateTime.nowAsDate;
    yield* db.enLote(
      q.ponerPortada(db.kysely, projectId, {
        storageRef,
        mimeType: tipo,
        sizeBytes: archivo.bytes,
        uploadedById: actorId,
        updatedAt: ahora
      }),
      q.marcarPortada(db.kysely, projectId, ahora),
      audit.siGano({
        actorUserId: actorId,
        action: "UPDATE_PROJECT_COVER",
        entityType: "Project",
        entityId: projectId
      })
    );
    // En disco, lo guardado es el temporal mismo; en R2 es otra cosa, y el temporal sobra.
    conservar(storageRef);

    if (anterior) {
      yield* (yield* Storage)
        .borrar(anterior.storageRef)
        .pipe(
          Effect.catchDefect((defecto) =>
            Effect.sync(() => console.error("[portada] no se pudo borrar la anterior", defecto))
          )
        );
    }
    return { coverUpdatedAt: ahora };
  },
  Effect.scoped,
  Effect.uninterruptible
);

export const leer = Effect.fnUntraced(function* (projectId: string) {
  const storage = yield* Storage;
  const portada = yield* consulta((k) => q.portadaDe(k, projectId));
  if (!portada || !(yield* storage.existe(portada.storageRef))) {
    return yield* new ERRORES.NOT_FOUND();
  }
  return { contenido: yield* storage.leer(portada.storageRef), mimeType: portada.mimeType };
});
