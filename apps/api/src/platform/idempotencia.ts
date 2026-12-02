import { createHash } from "node:crypto";
import { esClaveDeIdempotencia, IDEMPOTENCY_HEADER } from "@plataforma/shared";
import type { RequestHandler, Response } from "express";
import { createId } from "../db/id.js";
import { db } from "../lib/db.js";

/**
 * Lo que puede tardar un alta antes de que su reclamo se dé por abandonado: el proceso que lo tenía se
 * reinició sin terminar. El alta de proyecto, la más larga, tarda ~20 s con sus diez anclajes.
 */
export const RECLAMO_DE_IDEMPOTENCIA_MS = 5 * 60 * 1000;

/** El header que marca una respuesta repetida, no recién hecha. */
export const IDEMPOTENT_REPLAYED_HEADER = "Idempotent-Replayed";

const exito = (status: number) => status >= 200 && status < 300;

/**
 * La clave de idempotencia de las altas (SPEC-701 R3). Va entre `authorize` y el handler: reclama la
 * clave con un `INSERT` que gana uno solo (`(userId, key)` es único), y al responder guarda la
 * respuesta si fue 2xx o suelta la clave si no. Quien pierde el reclamo recibe la respuesta guardada,
 * 409 `IDEMPOTENCY_IN_PROGRESS` si la primera sigue corriendo, o 409 `IDEMPOTENCY_KEY_REUSED` si la
 * clave vino con otra ruta u otro body. Un reclamo sin respuesta más viejo que
 * `RECLAMO_DE_IDEMPOTENCIA_MS` se retoma, solo con la misma ruta y el mismo body. Sin header, pasa.
 */
export const idempotente: RequestHandler = async function idempotente(req, res, next) {
  const clave = req.get(IDEMPOTENCY_HEADER);
  if (clave === undefined) return next();
  if (!esClaveDeIdempotencia(clave)) {
    return res.status(400).json({ message: `Invalid ${IDEMPOTENCY_HEADER} header` });
  }

  const userId = req.user!.id;
  const ruta = `${req.method} ${req.originalUrl}`;
  const huella = createHash("sha256")
    .update(JSON.stringify(req.body ?? null))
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

  if (!reclamo) {
    const previa = await db
      .selectFrom("IdempotencyKey")
      .select(["ruta", "huella", "statusCode", "respuesta"])
      .where("userId", "=", userId)
      .where("key", "=", clave)
      .executeTakeFirst();

    if (previa && (previa.ruta !== ruta || previa.huella !== huella)) {
      return res.status(409).json({
        message: `${IDEMPOTENCY_HEADER} was already used for another request`,
        code: "IDEMPOTENCY_KEY_REUSED"
      });
    }
    // Sin fila, la primera terminó con error entre el reclamo y esta lectura: que reintente.
    if (previa?.statusCode == null) {
      return res.status(409).json({
        message: "A request with this Idempotency-Key is still in progress",
        code: "IDEMPOTENCY_IN_PROGRESS"
      });
    }
    return res
      .status(previa.statusCode)
      .set(IDEMPOTENT_REPLAYED_HEADER, "true")
      .type("application/json")
      .send(previa.respuesta);
  }

  // El handler responde con un solo `end` (oRPC y `res.json` igual): la respuesta se guarda antes de
  // salir, así un reintento que llega apenas la recibe ya la encuentra.
  const terminar = res.end.bind(res) as (...args: unknown[]) => Response;
  res.end = ((chunk?: unknown, ...resto: unknown[]) => {
    const guardar = exito(res.statusCode)
      ? db
          .updateTable("IdempotencyKey")
          .set({ statusCode: res.statusCode, respuesta: String(chunk) })
          .where("id", "=", id)
          .execute()
      : db.deleteFrom("IdempotencyKey").where("id", "=", id).execute();
    void guardar
      .catch((err: unknown) => {
        console.error("[idempotencia] no se guardó el resultado del reclamo", err);
      })
      .then(() => terminar(chunk, ...resto));
    return res;
  }) as Response["end"];

  return next();
};
