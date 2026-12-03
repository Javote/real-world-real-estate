import { Context, Effect, Layer } from "effect";
import { audit, auditSiGano, type EntradaDeAudit } from "../audit.js";
import { Db, type ErrorDeDb } from "./db.js";

export interface ServicioAudit {
  /** Escribe la fila ya, sola. */
  registrar(entrada: EntradaDeAudit): Effect.Effect<void, ErrorDeDb>;
  /** `audit`: la fila sin ejecutar, para el `enLote` de lo que audita. */
  fila(entrada: EntradaDeAudit): ReturnType<typeof audit>;
  /** `auditSiGano`: entra solo si la sentencia anterior del lote cambió una fila. */
  siGano(entrada: EntradaDeAudit): ReturnType<typeof auditSiGano>;
}

export class Audit extends Context.Service<Audit, ServicioAudit>()("@plataforma/api/Audit") {
  static readonly layer = Layer.effect(
    Audit,
    Effect.gen(function* () {
      const db = yield* Db;
      return {
        registrar: (entrada) => db.consulta((k) => audit(k, entrada).execute()).pipe(Effect.asVoid),
        fila: (entrada) => audit(db.kysely, entrada),
        siGano: (entrada) => auditSiGano(db.kysely, entrada)
      };
    })
  );

  /**
   * `registrar` anota en `registradas` y no escribe. `fila` y `siGano` son las consultas de producción:
   * no tocan la base hasta que corre el lote, y eso lo decide la capa de `Db`.
   */
  static readonly layerTest = (registradas: EntradaDeAudit[]) =>
    Layer.effect(
      Audit,
      Effect.gen(function* () {
        const db = yield* Db;
        return {
          registrar: (entrada) =>
            Effect.sync(() => {
              registradas.push(entrada);
            }),
          fila: (entrada) => audit(db.kysely, entrada),
          siGano: (entrada) => auditSiGano(db.kysely, entrada)
        };
      })
    );
}
