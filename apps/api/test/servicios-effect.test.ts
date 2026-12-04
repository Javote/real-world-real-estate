import { ERROR_CODES, type ErrorCode, MAQUINA_UNIDAD } from "@plataforma/shared";
import { Effect, Layer } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createId } from "../src/db/id.js";
import type { OnChainEventRow } from "../src/db/types.js";
import { db } from "../src/lib/db.js";
import type { Sesion } from "../src/middlewares/auth.js";
import type { EntradaDeAudit } from "../src/platform/audit.js";
import { Audit } from "../src/platform/servicios/audit.js";
import { correr } from "../src/platform/servicios/correr.js";
import { CurrentUser } from "../src/platform/servicios/current-user.js";
import { Db } from "../src/platform/servicios/db.js";
import { Entorno } from "../src/platform/servicios/entorno.js";
import { ERRORES, esErrorDeApi } from "../src/platform/servicios/errores.js";
import { FIXTURES } from "./global-setup.js";
import { usuarioConSesion } from "./helpers/sesion.js";

let proyecto: string;
let usuario: string;

beforeAll(async () => {
  proyecto = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  usuario = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.activo.email)
      .executeTakeFirstOrThrow()
  ).id;
});

afterAll(async () => {
  await db.destroy();
});

const auditsDe = (entityId: string) =>
  db.selectFrom("AuditLog").selectAll().where("entityId", "=", entityId).execute();

async function crearUnidad() {
  const id = createId();
  const ahora = new Date();
  await db
    .insertInto("Unit")
    .values({
      id,
      projectId: proyecto,
      unitReference: `SERVICIOS-${id}`,
      status: "available",
      priceMinorUnits: 1_000_000,
      currency: "USD",
      investorId: null,
      createdAt: ahora,
      updatedAt: ahora
    })
    .execute();
  return id;
}

const leerEntorno = Effect.gen(function* () {
  return yield* (yield* Entorno).leer;
});

const leerUsuario = Effect.gen(function* () {
  return yield* CurrentUser;
});

const estadoDe = async (unitId: string) =>
  (await db.selectFrom("Unit").select("status").where("id", "=", unitId).executeTakeFirstOrThrow())
    .status;

describe("ERRORES: un error con tag por cada código de ERROR_CODES", () => {
  it("cada código tiene su clase, con el código como tag y su mismo status y clave", () => {
    for (const codigo of Object.keys(ERROR_CODES) as ErrorCode[]) {
      const error = new ERRORES[codigo]();
      expect(error._tag).toBe(codigo);
      expect(error.status).toBe(ERROR_CODES[codigo].status);
      expect(error.clave).toBe(ERROR_CODES[codigo].clave);
      expect(error).toBeInstanceOf(Error);
    }
    expect(Object.keys(ERRORES)).toEqual(Object.keys(ERROR_CODES));
  });

  it("el mensaje es opcional", () => {
    expect(new ERRORES.NOT_FOUND().message).toBe("");
    expect(new ERRORES.UNAUTHORIZED({ message: "Invalid token" }).message).toBe("Invalid token");
  });

  it("se atrapa por su código con catchTag", async () => {
    const status = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* new ERRORES.DOSSIER_CHANGED();
      }).pipe(Effect.catchTag("DOSSIER_CHANGED", (e) => Effect.succeed(e.status)))
    );
    expect(status).toBe(409);
  });

  it("esErrorDeApi reconoce solo las instancias de ERRORES", () => {
    expect(esErrorDeApi(new ERRORES.CONFLICT())).toBe(true);
    expect(esErrorDeApi(null)).toBe(false);
    expect(esErrorDeApi({ _tag: "NO_ES_UN_CODIGO" })).toBe(false);
    expect(esErrorDeApi({ _tag: "NOT_FOUND" })).toBe(false);
    expect(esErrorDeApi(new Error("x"))).toBe(false);
  });
});

describe("Entorno", () => {
  it("la capa de producción lee el entorno del proceso", async () => {
    const leido = await Effect.runPromise(Effect.provide(leerEntorno, Entorno.layer));
    expect(leido.LOGIN_RATE_LIMIT_MAX).toBe(100_000);
    expect(leido.NODE_ENV).toBe("test");
  });

  it("lee en cada acceso: un cambio del proceso se ve sin rearmar la capa", async () => {
    const anterior = process.env.ANCHOR_DAILY_QUOTA;
    const dosVeces = Effect.gen(function* () {
      const { leer } = yield* Entorno;
      const antes = (yield* leer).ANCHOR_DAILY_QUOTA;
      process.env.ANCHOR_DAILY_QUOTA = "3";
      return [antes, (yield* leer).ANCHOR_DAILY_QUOTA];
    });
    try {
      expect(await Effect.runPromise(Effect.provide(dosVeces, Entorno.layer))).toEqual([
        100_000, 3
      ]);
    } finally {
      process.env.ANCHOR_DAILY_QUOTA = anterior;
    }
  });

  it("la de test parsea las variables que recibe, y sin ninguna da los defaults", async () => {
    const leer = (capa: Layer.Layer<Entorno>) =>
      Effect.runPromise(Effect.provide(leerEntorno, capa));
    expect((await leer(Entorno.layerTest())).PORT).toBe(8787);
    expect((await leer(Entorno.layerTest({ ANCHOR_DAILY_QUOTA: "7" }))).ANCHOR_DAILY_QUOTA).toBe(7);
  });
});

describe("Db", () => {
  const correr = <A, E>(efecto: Effect.Effect<A, E, Db>) =>
    Effect.runPromise(Effect.provide(efecto, Db.layer));

  it("consulta corre la función con el Kysely de la capa", async () => {
    const fila = await correr(
      Effect.gen(function* () {
        const servicio = yield* Db;
        expect(servicio.kysely).toBe(db);
        return yield* servicio.consulta((k) =>
          k.selectFrom("User").select("id").where("id", "=", usuario).executeTakeFirst()
        );
      })
    );
    expect(fila).toEqual({ id: usuario });
  });

  it("lo que tira la consulta es un defecto con el error original", async () => {
    const original = new Error("se cayó la base");
    await expect(
      correr(
        Effect.gen(function* () {
          return yield* (yield* Db).consulta(() => Promise.reject(original));
        })
      )
    ).rejects.toBe(original);
  });

  it("enLote devuelve las filas de cada sentencia", async () => {
    const [usuarios, auditadas] = await correr(
      Effect.gen(function* () {
        const servicio = yield* Db;
        return yield* servicio.enLote(
          servicio.kysely.selectFrom("User").select("id").where("id", "=", usuario),
          servicio.kysely.selectFrom("AuditLog").select("id").where("entityId", "=", createId())
        );
      })
    );
    expect(usuarios).toEqual([{ id: usuario }]);
    expect(auditadas).toEqual([]);
  });

  it("un lote que falla no deja nada y es un defecto con el error de la base", async () => {
    const entidad = createId();
    const fila = {
      id: createId(),
      actorUserId: null,
      action: "UPDATE_UNIT",
      entityType: "Unit",
      entityId: entidad,
      metadataJson: null,
      createdAt: new Date()
    };
    await expect(
      correr(
        Effect.gen(function* () {
          const { kysely, enLote } = yield* Db;
          return yield* enLote(
            kysely.insertInto("AuditLog").values(fila),
            kysely.insertInto("AuditLog").values(fila)
          );
        })
      )
    ).rejects.toThrow(/UNIQUE/);
    expect(await auditsDe(entidad)).toEqual([]);
  });

  it("transicionar arma la transición sobre su Kysely: la gana una sola escritura", async () => {
    const unidad = await crearUnidad();
    const reservar = Effect.gen(function* () {
      const servicio = yield* Db;
      return yield* servicio.consulta(() =>
        servicio
          .transicionar("Unit", unidad, MAQUINA_UNIDAD.reservar, { updatedAt: new Date() })
          .executeTakeFirst()
      );
    });
    expect((await correr(reservar)).numUpdatedRows).toBe(1n);
    expect((await correr(reservar)).numUpdatedRows).toBe(0n);
    expect(await estadoDe(unidad)).toBe("reserved");
  });

  describe("anclarConReclamo", () => {
    const evento = { id: "evento-de-prueba", txid: "ab".repeat(32) } as unknown as OnChainEventRow;
    const correrConEntorno = <A, E>(efecto: Effect.Effect<A, E, Db | Entorno>) =>
      Effect.runPromise(
        Effect.provide(
          efecto,
          Layer.merge(Db.layer, Entorno.layerTest({ ANCHOR_DAILY_QUOTA: "7" }))
        )
      );

    it("si el reclamo lo ganó otro devuelve null y no ancla", async () => {
      let anclados = 0;
      const resultado = await correr(
        Effect.gen(function* () {
          return yield* (yield* Db).anclarConReclamo({
            reclamar: Effect.succeed(undefined),
            anclar: () =>
              Effect.sync(() => {
                anclados++;
                return evento;
              })
          });
        })
      );
      expect(resultado).toBeNull();
      expect(anclados).toBe(0);
    });

    it("quien gana ancla, y los pasos ven los servicios de quien llama", async () => {
      const resultado = await correrConEntorno(
        Effect.gen(function* () {
          return yield* (yield* Db).anclarConReclamo({
            reclamar: Effect.gen(function* () {
              return (yield* (yield* Entorno).leer).ANCHOR_DAILY_QUOTA;
            }),
            anclar: () => Effect.succeed(evento)
          });
        })
      );
      expect(resultado).toEqual({ reclamo: 7, evento });
    });

    it("el error tipado de un paso vuelve tal cual", async () => {
      const error = await correr(
        Effect.flip(
          Effect.gen(function* () {
            return yield* (yield* Db).anclarConReclamo({
              reclamar: Effect.fail(new ERRORES.DOSSIER_NOT_SIGNABLE()),
              anclar: () => Effect.succeed(evento)
            });
          })
        )
      );
      expect(error).toBeInstanceOf(ERRORES.DOSSIER_NOT_SIGNABLE);
    });

    it("un defecto al anclar sigue siendo un defecto, con el error original", async () => {
      const caida = new Error("Blockfrost no responde");
      await expect(
        correr(
          Effect.gen(function* () {
            return yield* (yield* Db).anclarConReclamo({
              reclamar: Effect.succeed("reclamado"),
              anclar: () => Effect.die(caida)
            });
          })
        )
      ).rejects.toBe(caida);
    });
  });

  it("la capa de test usa el Kysely que recibe", async () => {
    const otro = db.withoutPlugins();
    const usado = await Effect.runPromise(
      Effect.provide(
        Effect.gen(function* () {
          const servicio = yield* Db;
          expect(servicio.kysely).toBe(otro);
          return yield* servicio.consulta((k) => Promise.resolve(k));
        }),
        Db.layerTest(otro)
      )
    );
    expect(usado).toBe(otro);
  });
});

describe("Audit", () => {
  const entrada = (entityId: string): EntradaDeAudit => ({
    actorUserId: usuario,
    action: "UPDATE_UNIT",
    entityType: "Unit",
    entityId,
    metadata: { campo: "status" }
  });

  const correr = <A, E>(efecto: Effect.Effect<A, E, Audit | Db>, capa = Audit.layer) =>
    Effect.runPromise(Effect.provide(efecto, capa.pipe(Layer.provideMerge(Db.layer))));

  it("registrar escribe la fila", async () => {
    const entidad = createId();
    await correr(
      Effect.gen(function* () {
        yield* (yield* Audit).registrar(entrada(entidad));
      })
    );
    const [fila] = await auditsDe(entidad);
    expect(fila).toMatchObject({ actorUserId: usuario, action: "UPDATE_UNIT", canal: "web" });
    expect(JSON.parse(fila!.metadataJson!)).toEqual({ campo: "status" });
  });

  it("fila viaja en el lote, y siGano entra solo si la sentencia anterior ganó", async () => {
    const unidad = await crearUnidad();
    const reservarYAuditar = (entidad: string) =>
      Effect.gen(function* () {
        const db = yield* Db;
        const audit = yield* Audit;
        yield* db.enLote(
          db.transicionar("Unit", unidad, MAQUINA_UNIDAD.reservar, { updatedAt: new Date() }),
          audit.siGano(entrada(entidad))
        );
      });
    const gano = createId();
    const perdio = createId();
    await correr(reservarYAuditar(gano));
    await correr(reservarYAuditar(perdio));
    expect(await auditsDe(gano)).toHaveLength(1);
    expect(await auditsDe(perdio)).toEqual([]);

    const suelta = createId();
    await correr(
      Effect.gen(function* () {
        yield* (yield* Db).enLote((yield* Audit).fila(entrada(suelta)));
      })
    );
    expect(await auditsDe(suelta)).toHaveLength(1);
  });

  it("la capa de test anota lo que registrar escribiría, sin escribirlo", async () => {
    const registradas: EntradaDeAudit[] = [];
    const entidad = createId();
    const sql = await correr(
      Effect.gen(function* () {
        const audit = yield* Audit;
        yield* audit.registrar(entrada(entidad));
        return [audit.fila(entrada(entidad)), audit.siGano(entrada(entidad))].map(
          (c) => c.compile().sql
        );
      }),
      Audit.layerTest(registradas)
    );
    expect(registradas).toEqual([entrada(entidad)]);
    expect(await auditsDe(entidad)).toEqual([]);
    expect(sql.every((s) => s.includes('"AuditLog"'))).toBe(true);
  });
});

describe("CurrentUser", () => {
  const leer = (capa: Layer.Layer<CurrentUser, unknown>) =>
    Effect.runPromise(Effect.provide(leerUsuario, capa));

  it("la capa de producción es la sesión que lee sesionDesde", async () => {
    const notario = await usuarioConSesion("notary", "current-user");
    const sesion = await leer(CurrentUser.layer(`Bearer ${notario.token}`));
    expect(sesion.usuario).toEqual({ id: notario.id, email: notario.email, role: "notary" });
    expect(sesion.agente).toBeUndefined();
  });

  it("sin sesión falla con UNAUTHORIZED y el mensaje del 401 de hoy", async () => {
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(leerUsuario, CurrentUser.layer(undefined)))
    );
    expect(error).toBeInstanceOf(ERRORES.UNAUTHORIZED);
    expect(error.status).toBe(401);
    expect(error.message).toBe("Missing or invalid token");

    const invalido = await Effect.runPromise(
      Effect.flip(Effect.provide(leerUsuario, CurrentUser.layer("Bearer no-es-un-token")))
    );
    expect(invalido.message).toBe("Invalid token");
  });

  it("la de test da la sesión que recibe", async () => {
    const sesion: Sesion = {
      usuario: { id: usuario, email: FIXTURES.activo.email, role: "developer" }
    };
    expect(await leer(CurrentUser.layerTest(sesion))).toBe(sesion);
  });
});

describe("correr: el puente de oRPC a Effect", () => {
  const delContrato = { NOT_FOUND: () => new Error("el NOT_FOUND del contrato") };

  it("devuelve el valor, con los servicios de producción", async () => {
    const leerProyecto = Db.use((db) =>
      db.consulta((k) => k.selectFrom("Project").select("id").where("id", "=", proyecto).execute())
    );
    expect(await correr(leerProyecto)).toEqual([{ id: proyecto }]);
  });

  it("un error de ERRORES sale como el error del contrato con su mismo código", async () => {
    await expect(correr(Effect.fail(new ERRORES.NOT_FOUND()), delContrato)).rejects.toThrow(
      "el NOT_FOUND del contrato"
    );
  });

  it("un defecto, como una falla de la base, sale tal cual: el mismo objeto", async () => {
    const original = new Error("SQLITE_CONSTRAINT: lo que dijo libSQL");
    const falla = Db.use((db) => db.consulta(() => Promise.reject(original)));
    await expect(correr(falla)).rejects.toBe(original);
  });
});
