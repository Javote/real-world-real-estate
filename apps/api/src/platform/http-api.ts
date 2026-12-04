import { AsyncLocalStorage } from "node:async_hooks";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import type { ClaseDeAgente, Guard } from "@plataforma/shared/contract";
import {
  Api,
  Autorizacion,
  ClaseDeLaRuta,
  CurrentUser,
  NoEncontradoPorElGuard,
  PedidoInvalido,
  Prohibido,
  ReglaDeAcceso,
  SinSesion
} from "@plataforma/shared/http-api";
import { Cause, Context, Effect, Layer, Option, Predicate, SchemaIssue, Scope } from "effect";
import { FindMyWay, HttpRouter, HttpServer } from "effect/http";
import { HttpApi, HttpApiBuilder, HttpApiError } from "effect/http-api";
import type { unhandled } from "effect/Types";
import type { RequestHandler } from "express";
import { autorizar, type LectorDeParam, sesionDesde } from "../middlewares/auth.js";
import * as dossier from "../modules/dossier/casos.js";
import { alcancePermite, FUERA_DEL_ALCANCE } from "./agente.js";
import { conAgente } from "./canal.js";
import { capaDeProduccion } from "./servicios/correr.js";

export type SesionDelPedido = Awaited<ReturnType<typeof sesionDesde>>;

// La sesión la resuelve el montaje en Express, antes de entrar al handler, para correrlo con el canal
// del audit a la vista (`conAgente`). El middleware la lee de acá: la fibra arranca en ese contexto.
const almacen = new AsyncLocalStorage<SesionDelPedido>();

const formatearIssues = SchemaIssue.makeFormatterStandardSchemaV1();

/** Lo que oRPC manda en `data.issues`: dónde y qué, sin los códigos propios de Zod. */
function issuesDe(error: HttpApiError.HttpApiSchemaError) {
  return formatearIssues(error.cause.issue).issues.map((issue) => ({
    path: issue.path as ReadonlyArray<string | number>,
    message: issue.message
  }));
}

/**
 * El `HttpApiSchemaError` del decode de params, query o payload. Un middleware de seguridad lo ve
 * envuelto en el `HandlerError` privado del builder (`{ error }`), que tampoco aparece en su tipo.
 */
const errorDelDecode = (fallo: unknown) =>
  Predicate.hasProperty(fallo, "error") && HttpApiError.HttpApiSchemaError.is(fallo.error)
    ? Option.some(fallo.error)
    : Option.none();

/** La regla de D-088 que el endpoint anota. Sin regla no se sirve: es un error de configuración. */
export const reglaDe = (anotaciones: Context.Context<never>): Guard =>
  Option.getOrThrowWith(
    Context.getOption(anotaciones, ReglaDeAcceso),
    () => new Error("Route misconfiguration: endpoint without guard")
  );

/** La clase de agente que el endpoint anota (SPEC-701 R2). Sin clase, `nunca`. */
export const claseDe = (anotaciones: Context.Context<never>): ClaseDeAgente =>
  Option.getOrElse(Context.getOption(anotaciones, ClaseDeLaRuta), () => "nunca" as const);

/**
 * El guard de un endpoint, como `guardOrpc`: la sesión, el alcance del token contra la clase de la
 * ruta, y `autorizar` con la regla y los params crudos. Los mismos status y mensajes que Express.
 */
export const guardar = Effect.fnUntraced(function* (
  regla: Guard,
  clase: ClaseDeAgente,
  sesion: SesionDelPedido | undefined,
  params: Readonly<Record<string, string | undefined>>
) {
  if ("sinSesion" in regla) {
    return yield* Effect.die(new Error("Route misconfiguration: public endpoint behind auth"));
  }
  if (!sesion || "rechazo" in sesion) {
    return yield* new SinSesion.Clase({ message: sesion?.rechazo ?? "Missing or invalid token" });
  }
  if (sesion.agente && !alcancePermite(sesion.agente.alcance, clase)) {
    return yield* new Prohibido.Clase({ message: FUERA_DEL_ALCANCE });
  }

  // El guard corre antes del decode del payload: una regla que lee el body no tiene qué leer.
  const leer: LectorDeParam = (param, en) =>
    en === "body"
      ? { ok: false, status: 500, message: `Route misconfiguration: "${param}" read from the body` }
      : (params[param] ?? { ok: false, status: 400, message: `Missing or invalid "${param}"` });
  const { usuario, veredicto } = yield* Effect.promise(() => autorizar(sesion, leer, regla));
  if (!veredicto.ok) {
    const { status, message } = veredicto;
    if (status === 403) return yield* new Prohibido.Clase({ message });
    if (status === 404) return yield* new NoEncontradoPorElGuard.Clase({ message });
    if (status === 400) return yield* new PedidoInvalido.Clase({ message });
    return yield* Effect.die(new Error(message));
  }
  return { id: usuario.id, role: usuario.role };
});

/**
 * `Autorizacion` corre antes del decode de params y payload: 401 antes que 403, y 403 antes que 400.
 * El 400 del decode sale con la forma del de oRPC (`Input validation failed` y `data.issues`).
 */
const AutorizacionLive = Layer.succeed(Autorizacion)({
  bearerAuth: (handler, { endpoint }) =>
    Effect.gen(function* () {
      const ruta = yield* HttpRouter.RouteContext;
      const usuario = yield* guardar(
        reglaDe(endpoint.annotations),
        claseDe(endpoint.annotations),
        yield* Effect.sync(() => almacen.getStore()),
        ruta.params
      );
      return yield* handler.pipe(
        Effect.provideService(CurrentUser, usuario),
        // Sin esto, el decode que falla sale 400 con el cuerpo vacío.
        Effect.catchCause((causa) => {
          const error = Cause.findErrorOption(causa).pipe(Option.flatMap(errorDelDecode));
          return Effect.failCause<unhandled | InstanceType<typeof PedidoInvalido.Clase>>(
            Option.isNone(error)
              ? causa
              : Cause.fail(
                  new PedidoInvalido.Clase({
                    message: "Input validation failed",
                    issues: issuesDe(error.value)
                  })
                )
          );
        })
      );
    })
});

/** Lo que filtra "lo suyo" del notary: el admin ve todo (`null`). */
const propioDelNotary = CurrentUser.use((u) => Effect.succeed(u.role === "admin" ? null : u.id));

const DossierLive = HttpApiBuilder.group(Api, "dossier", (handlers) =>
  handlers
    .handle("kpis", () => Effect.flatMap(propioDelNotary, dossier.kpis))
    .handle("pendientes", () => dossier.cola)
    .handle("porId", ({ params }) => dossier.leerPorId(params.id))
    .handle("firmas", ({ query }) =>
      Effect.flatMap(propioDelNotary, (signedById) =>
        dossier.firmasDe({ limit: query.limit, cursor: query.cursor, signedById })
      )
    )
    .handle("deLaUnidad", ({ params }) => dossier.leerDeLaUnidad(params.id))
);

const ApiLive = HttpApiBuilder.layer(Api).pipe(
  Layer.provide(DossierLive),
  Layer.provide(AutorizacionLive)
);

type Ruta = { metodo: string; path: string; regla: Guard; clase: ClaseDeAgente };

/** Los endpoints del HttpApi, con su regla y su clase: los lee el inventario de rutas. */
export function rutasDelHttpApi(): Ruta[] {
  const rutas: Ruta[] = [];
  HttpApi.reflect(Api, {
    onGroup: () => {},
    onEndpoint: ({ endpoint, mergedAnnotations }) => {
      rutas.push({
        metodo: endpoint.method,
        path: endpoint.path,
        regla: reglaDe(mergedAnnotations),
        clase: claseDe(mergedAnnotations)
      });
    }
  });
  return rutas;
}

/**
 * El HttpApi montado dentro de Express (R3): atiende lo suyo y deja seguir lo demás, como el router
 * oRPC raíz. Va después de él: un path estático que siga en oRPC le gana a un `/:id` del HttpApi del
 * mismo nivel (así fue `/notary/dossiers/pending` hasta mudarse en E4). Va después de `express.json()`, así que por ahora solo sirve endpoints sin
 * cuerpo. La sesión se resuelve acá y no en el middleware, para correr el handler con el canal del
 * audit a la vista (`conAgente`): sin Express (R4), el canal pasa a ser un servicio.
 */
export function montarHttpApi(): RequestHandler {
  const nodeHandler = Effect.runSync(
    Effect.gen(function* () {
      const app = yield* HttpRouter.toHttpEffect(
        ApiLive.pipe(Layer.provide(HttpServer.layerServices))
      );
      // Los servicios de los casos se arman una vez, no por pedido: los mismos de `correr`.
      const servicios = yield* Layer.build(capaDeProduccion);
      return yield* NodeHttpServer.makeHandler(app.pipe(Effect.provideContext(servicios)), {
        scope: yield* Scope.Scope
      });
    }).pipe(Scope.provide(Scope.makeUnsafe()))
  );

  const rutas = FindMyWay.make<true>();
  for (const { metodo, path } of rutasDelHttpApi()) {
    rutas.on(metodo as never, path as never, true);
  }

  return async function routerHttpApi(req, res, next) {
    if (!rutas.find(req.method, req.path)) return next();
    const sesion = await sesionDesde(req.headers.authorization);
    const agente = "rechazo" in sesion ? undefined : sesion.agente;
    conAgente(agente, () => almacen.run(sesion, () => nodeHandler(req, res)));
  };
}
