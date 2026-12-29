import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { finished, pipeline } from "node:stream/promises";
import * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
import * as NodeMultipart from "@effect/platform-node/NodeMultipart";
import { PedidoInvalido } from "@plataforma/shared/http-api";
import { Data, Effect, Stream } from "effect";
import { HttpServerRequest, type Multipart } from "effect/http";
import { createId } from "../db/id.js";
import { rutaDeSubida } from "../lib/upload.js";
import { ERRORES } from "./servicios/errores.js";

export type ArchivoRecibido = {
  readonly ruta: string;
  /** El nombre en disco y en el storage: opaco, sin nada del original (regla 2). */
  readonly nombreOpaco: string;
  readonly nombre: string;
  readonly tipo: string;
  readonly bytes: number;
};

class ArchivoDemasiadoGrande extends Data.TaggedError("ArchivoDemasiadoGrande") {}

/**
 * Baja a disco los archivos de un multipart, uno por uno y sin tenerlos en memoria. Al cerrarse el scope
 * se borran todos, salvo los que se `conservar`on: un pedido que falla no deja ninguno (regla 10).
 */
export const recibirArchivos = Effect.fnUntraced(function* (
  partes: Stream.Stream<Multipart.Part, Multipart.MultipartError>,
  limites: { readonly campo: string; readonly maxArchivos: number; readonly maxBytes: number }
) {
  const archivos: ArchivoRecibido[] = [];
  const campos: Record<string, string | string[]> = Object.create(null);
  const conservados = new Set<string>();

  const guardar = Effect.fnUntraced(function* (parte: Multipart.File) {
    const nombreOpaco = createId();
    const ruta = rutaDeSubida(nombreOpaco);
    yield* Effect.addFinalizer(() =>
      conservados.has(ruta) ? Effect.void : Effect.promise(() => rm(ruta, { force: true }))
    );
    let bytes = 0;
    async function* contar(origen: AsyncIterable<Buffer>) {
      for await (const pedazo of origen) {
        bytes += pedazo.length;
        if (bytes > limites.maxBytes) throw new ArchivoDemasiadoGrande();
        yield pedazo;
      }
    }
    yield* Effect.promise(() =>
      pipeline(NodeMultipart.fileToReadable(parte), contar, createWriteStream(ruta))
    ).pipe(
      Effect.catchDefect((defecto) =>
        defecto instanceof ArchivoDemasiadoGrande
          ? Effect.fail(new ERRORES.LIMIT_FILE_SIZE())
          : Effect.die(defecto)
      )
    );
    archivos.push({
      ruta,
      nombreOpaco,
      // Sin la carpeta que algunos clientes mandan adelante, ni los parámetros del tipo.
      nombre: parte.name.replace(/^.*[\\/]/, ""),
      tipo: parte.contentType.replace(/;.*$/, ""),
      bytes
    });
  });

  const recibir = Effect.fnUntraced(function* (parte: Multipart.Part) {
    if (parte._tag === "Field") {
      const previo = campos[parte.key];
      campos[parte.key] = previo === undefined ? parte.value : [previo, parte.value].flat();
      return;
    }
    if (parte.key !== limites.campo) {
      return yield* new PedidoInvalido.Clase({ message: "Unexpected file field" });
    }
    if (archivos.length === limites.maxArchivos) {
      return yield* new PedidoInvalido.Clase({ message: "Too many files" });
    }
    yield* guardar(parte);
  });

  yield* Stream.runForEach(partes, recibir).pipe(
    Effect.catchTag("MultipartError", (error) =>
      Effect.fail(
        new PedidoInvalido.Clase({ message: `Malformed multipart body: ${error.message}` })
      )
    )
  );

  return { archivos, campos, conservar: (ruta: string) => void conservados.add(ruta) };
});

/**
 * Lee y tira lo que queda del cuerpo: si se responde antes, el cliente que todavía está subiendo ve la
 * conexión cortada y no la respuesta. Más allá del tope no es una subida, y se le corta.
 */
export const drenarElCuerpo = (tope: number) =>
  HttpServerRequest.HttpServerRequest.use((pedido) =>
    Effect.promise(async () => {
      const req = NodeHttpServerRequest.toIncomingMessage(pedido) as IncomingMessage;
      let leidos = 0;
      req.on("data", (pedazo: Buffer) => {
        leidos += pedazo.length;
        if (leidos > tope) req.destroy();
      });
      req.resume();
      await finished(req, { writable: false }).catch(() => {});
    })
  );
