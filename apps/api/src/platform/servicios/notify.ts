import { Context, Effect, Layer } from "effect";
import {
  type EntradaDeNotificacion,
  type EntradasDeNotificacion,
  notify,
  notifySiGano
} from "../notify.js";
import { Db } from "./db.js";

/**
 * Las notificaciones viajan siempre en el `enLote` de la mutación que avisan (SPEC-613): este servicio
 * da las consultas sin ejecutar, como `fila` y `siGano` de `Audit`.
 */
export interface ServicioNotify {
  /** `notify`: una, o varias en un solo INSERT. */
  fila(entradas: EntradasDeNotificacion): ReturnType<typeof notify>;
  /** `notifySiGano`: entra solo si la sentencia anterior del lote cambió una fila. */
  siGano(entrada: EntradaDeNotificacion): ReturnType<typeof notifySiGano>;
}

export class Notify extends Context.Service<Notify, ServicioNotify>()("@plataforma/api/Notify") {
  static readonly layer = Layer.effect(
    Notify,
    Effect.gen(function* () {
      const db = yield* Db;
      return {
        fila: (entradas) => notify(db.kysely, entradas),
        siGano: (entrada) => notifySiGano(db.kysely, entrada)
      };
    })
  );
}
