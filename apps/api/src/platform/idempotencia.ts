import { createHash } from "node:crypto";
import { esClaveDeIdempotencia, IDEMPOTENCY_HEADER } from "@plataforma/shared";
import { CurrentUser, Idempotencia, PedidoInvalido } from "@plataforma/shared/http-api";
import { Effect, Layer } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import type { RequestHandler, Response } from "express";
import { createId } from "../db/id.js";
import { db } from "../lib/db.js";
import { ERRORES } from "./servicios/errores.js";

/**
 * Lo que puede tardar un alta antes de que su reclamo se dé por abandonado: el proceso que lo tenía se
 * reinició sin terminar. El alta de proyecto, la más larga, tarda ~20 s con sus diez anclajes.
 */
export const RECLAMO_DE_IDEMPOTENCIA_MS = 5 * 60 * 1000;

/** El header que marca una respuesta repetida, no recién hecha. */
export const IDEMPOTENT_REPLAYED_HEADER = "Idempotent-Replayed";

const CLAVE_INVALIDA = `Invalid ${IDEMPOTENCY_HEADER} header`;
const MENSAJES = {
  IDEMPOTENCY_KEY_REUSED: `${IDEMPOTENCY_HEADER} was already used for another request`,
  IDEMPOTENCY_IN_PROGRESS: "A request with this Idempotency-Key is still in progress"
} as const;

const exito = (status: number) => status >= 200 && status < 300;

type Reclamo =
  | { ganado: true; terminar: (status: number, cuerpo: string) => Promise<void> }
  | { ganado: false; codigo: keyof typeof MENSAJES }
  | { ganado: false; statusCode: number; respuesta: string | null };

/**
 * La clave de idempotencia de las altas (SPEC-701 R3): la reclama un `INSERT` que gana uno solo
 * (`(userId, key)` es único), y `terminar` guarda la respuesta si fue 2xx o suelta la clave si no. Quien
 * pierde recibe la respuesta guardada, `IDEMPOTENCY_IN_PROGRESS` si la primera sigue corriendo, o
 * `IDEMPOTENCY_KEY_REUSED` si la clave vino con otra ruta u otro cuerpo. Un reclamo sin respuesta más
 * viejo que `RECLAMO_DE_IDEMPOTENCIA_MS` se retoma, solo con la misma ruta y el mismo cuerpo.
 */
async function reclamar(pedido: {
  userId: string;
  clave: string;
  ruta: string;
  cuerpo: unknown;
}): Promise<Reclamo> {
  const { userId, clave, ruta } = pedido;
  const huella = createHash("sha256")
    .update(JSON.stringify(pedido.cuerpo ?? null))
    .digest("hex");
  const ahora = new Date();
  const id = createId();

  const reclamo = await db
    .insertInto("IdempotencyKey")
    .values({ id, userId, key: clave, ruta, huella, createdAt: ahora })
    .onConflict((oc) =>
      oc
        .columns(["userId", "key"])
        .doUpdateSet({ id, createdAt: ahora })
        .where("IdempotencyKey.statusCode", "is", null)
        .where("IdempotencyKey.ruta", "=", ruta)
        .where("IdempotencyKey.huella", "=", huella)
        .where(
          "IdempotencyKey.createdAt",
          "<",
          new Date(ahora.getTime() - RECLAMO_DE_IDEMPOTENCIA_MS)
        )
    )
    .returning("id")
    .executeTakeFirst();

  if (reclamo) {
    return {
      ganado: true,
      terminar: (status, cuerpo) =>
        (exito(status)
          ? db
              .updateTable("IdempotencyKey")
              .set({ statusCode: status, respuesta: cuerpo })
              .where("id", "=", id)
              .execute()
          : db.deleteFrom("IdempotencyKey").where("id", "=", id).execute()
        ).then(
          () => undefined,
          (err: unknown) => {
            console.error("[idempotencia] no se guardó el resultado del reclamo", err);
          }
        )
    };
  }

  const previa = await db
    .selectFrom("IdempotencyKey")
    .select(["ruta", "huella", "statusCode", "respuesta"])
    .where("userId", "=", userId)
    .where("key", "=", clave)
    .executeTakeFirst();

  if (previa && (previa.ruta !== ruta || previa.huella !== huella)) {
    return { ganado: false, codigo: "IDEMPOTENCY_KEY_REUSED" };
  }
  // Sin fila, la primera terminó con error entre el reclamo y esta lectura: que reintente.
  if (previa?.statusCode == null) return { ganado: false, codigo: "IDEMPOTENCY_IN_PROGRESS" };
  return { ganado: false, statusCode: previa.statusCode, respuesta: previa.respuesta };
}

/** El borde de Express: entre `authorize` y el handler. Sin header, pasa. */
export const idempotente: RequestHandler = async function idempotente(req, res, next) {
  const clave = req.get(IDEMPOTENCY_HEADER);
  if (clave === undefined) return next();
  if (!esClaveDeIdempotencia(clave)) return res.status(400).json({ message: CLAVE_INVALIDA });

  const reclamo = await reclamar({
    userId: req.user!.id,
    clave,
    ruta: `${req.method} ${req.originalUrl}`,
    cuerpo: req.body
  });
  if (!reclamo.ganado) {
    return "codigo" in reclamo
      ? res.status(409).json({ message: MENSAJES[reclamo.codigo], code: reclamo.codigo })
      : res
          .status(reclamo.statusCode)
          .set(IDEMPOTENT_REPLAYED_HEADER, "true")
          .type("application/json")
          .send(reclamo.respuesta);
  }

  // El handler responde con un solo `end` (oRPC y `res.json` igual): la respuesta se guarda antes de
  // salir, así un reintento que llega apenas la recibe ya la encuentra.
  const terminar = res.end.bind(res) as (...args: unknown[]) => Response;
  res.end = ((chunk?: unknown, ...resto: unknown[]) => {
    void reclamo.terminar(res.statusCode, String(chunk)).then(() => terminar(chunk, ...resto));
    return res;
  }) as Response["end"];

  return next();
};

/** El borde del HttpApi, para el endpoint que declara `Idempotencia`. */
export const IdempotenciaLive = Layer.succeed(Idempotencia)((handler) =>
  Effect.gen(function* () {
    const pedido = yield* HttpServerRequest.HttpServerRequest;
    const clave = pedido.headers[IDEMPOTENCY_HEADER.toLowerCase()];
    if (clave === undefined) return yield* handler;
    if (!esClaveDeIdempotencia(clave)) {
      return yield* new PedidoInvalido.Clase({ message: CLAVE_INVALIDA });
    }

    const { id: userId } = yield* CurrentUser;
    // Un JSON roto no tiene qué comparar: lo rechaza el decode, y la clave se suelta.
    const cuerpo = yield* Effect.orElseSucceed(pedido.json, () => null);
    const reclamo = yield* Effect.promise(() =>
      reclamar({ userId, clave, ruta: `${pedido.method} ${pedido.originalUrl}`, cuerpo })
    );
    if (!reclamo.ganado) {
      if ("codigo" in reclamo) return yield* new ERRORES[reclamo.codigo]();
      return HttpServerResponse.text(reclamo.respuesta!, {
        status: reclamo.statusCode,
        contentType: "application/json",
        headers: { [IDEMPOTENT_REPLAYED_HEADER]: "true" }
      });
    }

    const respuesta = yield* handler.pipe(
      Effect.onError(() => Effect.promise(() => reclamo.terminar(500, "")))
    );
    yield* Effect.promise(async () =>
      reclamo.terminar(respuesta.status, await HttpServerResponse.toWeb(respuesta).text())
    );
    return respuesta;
  })
);
