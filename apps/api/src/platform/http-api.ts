import { AsyncLocalStorage } from "node:async_hooks";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import type { ClaseDeAgente, Guard, ReglaDeAutorizacion } from "@plataforma/shared/contract";
import {
  Api,
  Autorizacion,
  ClaseDeLaRuta,
  CurrentUser,
  Esquemas,
  Idempotencia,
  NoEncontradoPorElGuard,
  PedidoInvalido,
  Prohibido,
  Publico,
  ReglaDeAcceso,
  SinSesion
} from "@plataforma/shared/http-api";
import { ByteSize, Cause, Context, Effect, Layer, Option, Predicate, Schema, Scope } from "effect";
import {
  FindMyWay,
  HttpIncomingMessage,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse
} from "effect/http";
import { HttpApi, HttpApiBuilder, type HttpApiEndpoint, HttpApiError } from "effect/http-api";
import type { unhandled } from "effect/Types";
import type { RequestHandler } from "express";
import { autorizar, type LectorDeParam, sesionDesde } from "../middlewares/auth.js";
import { AperturasLive } from "../modules/aperturas/http-api.js";
import { AuditLive } from "../modules/audit/http-api.js";
import { AuthLive } from "../modules/auth/http-api.js";
import { CertifierLive } from "../modules/certifier/http-api.js";
import { ContratosLive } from "../modules/contratos/http-api.js";
import { DeveloperLive } from "../modules/developer/http-api.js";
import { DisputasLive } from "../modules/disputas/http-api.js";
import * as dossier from "../modules/dossier/casos.js";
import { leerSecciones, revisarSeccion } from "../modules/dossier/secciones.js";
import { EncuestasLive } from "../modules/encuestas/http-api.js";
import { EvidenceLive } from "../modules/evidence/http-api.js";
import { MetricasLive } from "../modules/metricas/http-api.js";
import { NotificacionesLive } from "../modules/notificaciones/http-api.js";
import { PasskeysLive } from "../modules/passkeys/http-api.js";
import { ProfileLive } from "../modules/profile/http-api.js";
import { ProjectLive } from "../modules/project/http-api.js";
import { StageLive } from "../modules/stage/http-api.js";
import { UsersLive } from "../modules/users/http-api.js";
import { WalletsLive } from "../modules/wallets/http-api.js";
import { alcancePermite, FUERA_DEL_ALCANCE } from "./agente.js";
import { conAgente } from "./canal.js";
import { conStatus } from "./con-status.js";
import { IdempotenciaLive } from "./idempotencia.js";
import { issuesDe } from "./issues.js";
import { capaDeProduccion } from "./servicios/correr.js";

export type SesionDelPedido = Awaited<ReturnType<typeof sesionDesde>>;

// La sesión la resuelve el montaje en Express, antes de entrar al handler, para correrlo con el canal
// del audit a la vista (`conAgente`). El middleware la lee de acá: la fibra arranca en ese contexto.
const almacen = new AsyncLocalStorage<SesionDelPedido>();

/**
 * El `HttpApiSchemaError` del decode de params, query o payload. Un middleware de seguridad lo ve
 * envuelto en el `HandlerError` privado del builder (`{ error }`), que tampoco aparece en su tipo.
 */
const errorDelDecode = (fallo: unknown) =>
  HttpApiError.HttpApiSchemaError.is(fallo)
    ? Option.some(fallo)
    : Predicate.hasProperty(fallo, "error") && HttpApiError.HttpApiSchemaError.is(fallo.error)
      ? Option.some(fallo.error)
      : Option.none();

/** Sin esto, el decode que falla sale 400 con el cuerpo vacío: con esto, el 400 de oRPC. */
const conElDecodeDeOrpc = <A, R>(handler: Effect.Effect<A, unhandled, R>) =>
  handler.pipe(
    Effect.catchCause((causa) => {
      const error = Cause.findErrorOption(causa).pipe(Option.flatMap(errorDelDecode));
      return Effect.failCause<unhandled | InstanceType<typeof PedidoInvalido.Clase>>(
        Option.isNone(error)
          ? causa
          : Cause.fail(
              new PedidoInvalido.Clase({
                message: "Input validation failed",
                issues: issuesDe(error.value.cause)
              })
            )
      );
    })
  );

const recibeArchivos = (payload: HttpApiEndpoint.PayloadMap): boolean =>
  [...payload.values()].some(({ encoding }) => encoding._tag === "Multipart");

/**
 * Una escritura que arrancó termina aunque el cliente corte, como en Express: Effect interrumpe el
 * handler al cerrarse la conexión, y una transacción quedaría en la cadena sin su audit. Lo que se
 * puede cortar es leer el cuerpo, que queda guardado en el pedido; el que recibe archivos lo lee
 * adentro del handler, y lo resuelve ahí (`modules/evidence/subir.ts`).
 */
const enteraSiEscribe = <A, E, R>(
  handler: Effect.Effect<A, E, R>,
  { method, payload }: { readonly method: string; readonly payload: HttpApiEndpoint.PayloadMap }
) =>
  method === "GET" || recibeArchivos(payload)
    ? handler
    : HttpServerRequest.HttpServerRequest.use((pedido) => Effect.exit(pedido.text)).pipe(
        Effect.andThen(Effect.uninterruptible(handler))
      );

/** La regla de D-088 que el endpoint anota. Sin regla no se sirve: es un error de configuración. */
export const reglaDe = (anotaciones: Context.Context<never>): Guard =>
  Option.getOrThrowWith(
    Context.getOption(anotaciones, ReglaDeAcceso),
    () => new Error("Route misconfiguration: endpoint without guard")
  );

/** La clase de agente que el endpoint anota (SPEC-701 R2). Sin clase, `nunca`. */
export const claseDe = (anotaciones: Context.Context<never>): ClaseDeAgente =>
  Option.getOrElse(Context.getOption(anotaciones, ClaseDeLaRuta), () => "nunca" as const);

/** De dónde lee la regla sus params: el path y el query crudos, y el cuerpo, que se pide una sola vez. */
export type EntradaDelGuard = {
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly query: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly cuerpo: Effect.Effect<unknown>;
};

const tieneFormaDeId = Schema.is(Esquemas.Cuid);

const leeElCuerpo = ({ acceso }: ReglaDeAutorizacion): boolean =>
  (typeof acceso !== "string" && "alguna" in acceso ? acceso.alguna : [acceso]).some(
    (r) => typeof r !== "string" && "proyecto" in r && r.proyecto.en === "body"
  );

/**
 * El guard de un endpoint: la sesión, el alcance del token contra la clase de la
 * ruta, y `autorizar` con la regla y los params crudos. Los mismos status y mensajes que Express. El
 * cuerpo se lee solo si la regla lo pide, y después de la sesión.
 */
export const guardar = Effect.fnUntraced(function* (
  regla: Guard,
  clase: ClaseDeAgente,
  sesion: SesionDelPedido | undefined,
  entrada: EntradaDelGuard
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

  const cuerpo = leeElCuerpo(regla) ? yield* entrada.cuerpo : undefined;
  const fuentes = { path: entrada.params, query: entrada.query, body: cuerpo };
  const leer: LectorDeParam = (param, en) => {
    const fuente = fuentes[en];
    const valor = Predicate.hasProperty(fuente, param) ? fuente[param] : undefined;
    // Un id del path sin forma de id es 400 antes de buscarlo: no se confunde con uno que no existe.
    return typeof valor === "string" && (en === "path" ? tieneFormaDeId(valor) : valor)
      ? valor
      : { ok: false, status: 400, message: `Missing or invalid "${param}"` };
  };
  const { usuario, veredicto } = yield* Effect.promise(() => autorizar(sesion, leer, regla));
  if (!veredicto.ok) {
    const { status, message } = veredicto;
    if (status === 403) return yield* new Prohibido.Clase({ message });
    if (status === 404) return yield* new NoEncontradoPorElGuard.Clase({ message });
    // Queda el 400: el 500 es de `paramsDeRequest`, el lector de Express.
    return yield* new PedidoInvalido.Clase({ message });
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
      const pedido = yield* HttpServerRequest.HttpServerRequest;
      const usuario = yield* guardar(
        reglaDe(endpoint.annotations),
        claseDe(endpoint.annotations),
        yield* Effect.sync(() => almacen.getStore()),
        {
          params: ruta.params,
          query: yield* HttpServerRequest.ParsedSearchParams,
          // Queda guardado en el pedido: el decode del payload no lo vuelve a leer. Un JSON roto no
          // tiene params que leer.
          cuerpo: Effect.orElseSucceed(pedido.json, () => undefined)
        }
      );
      return yield* conElDecodeDeOrpc(
        enteraSiEscribe(handler.pipe(Effect.provideService(CurrentUser, usuario)), endpoint)
      );
    })
});

/** Lo público: solo un endpoint que anota `{ sinSesion: true }`, y con el 400 de oRPC. */
export const servirPublico = <A, R>(
  handler: Effect.Effect<A, unhandled, R>,
  { endpoint }: { readonly endpoint: { readonly annotations: Context.Context<never> } }
) =>
  "sinSesion" in reglaDe(endpoint.annotations)
    ? conElDecodeDeOrpc(handler)
    : Effect.die(new Error("Route misconfiguration: endpoint with a guard served as public"));

const PublicoLive = Layer.succeed(Publico)((handler, opciones) =>
  servirPublico(enteraSiEscribe(handler, opciones.endpoint), opciones)
);

/** Lo que filtra "lo suyo" del notary: el admin ve todo (`null`). */
const propioDelNotary = CurrentUser.use((u) => Effect.succeed(u.role === "admin" ? null : u.id));

const DossierLive = HttpApiBuilder.group(Api, "dossier", (handlers) =>
  handlers
    .handle("kpis", () => Effect.flatMap(propioDelNotary, dossier.kpis))
    .handle("pendientes", () => dossier.cola())
    .handle("porId", ({ params }) => dossier.leerPorId(params.id))
    .handle("firmas", ({ query }) =>
      Effect.flatMap(propioDelNotary, (signedById) =>
        dossier.firmasDe({ limit: query.limit, cursor: query.cursor, signedById })
      )
    )
    .handle("deLaUnidad", ({ params }) => dossier.leerDeLaUnidad(params.id))
    .handle("firmar", ({ params, payload }) =>
      CurrentUser.use((u) =>
        dossier.firmar({ dossierId: params.id, notaryId: u.id, masterHash: payload.masterHash })
      ).pipe(
        Effect.flatMap(
          ({
            status,
            body
          }): Effect.Effect<
            typeof Esquemas.FirmaDelDossier.Type | HttpServerResponse.HttpServerResponse
          > =>
            status === 201 ? Effect.succeed(body) : conStatus(200, Esquemas.FirmaDelDossier, body)
        )
      )
    )
    .handle("rechazar", ({ params, payload }) =>
      CurrentUser.use((u) =>
        dossier.rechazar({
          dossierId: params.id,
          notaryId: u.id,
          nota: payload.note,
          masterHash: payload.masterHash
        })
      )
    )
    .handle("secciones", ({ params }) => leerSecciones(params.id))
    .handle("revisarSeccion", ({ params, payload }) =>
      CurrentUser.use((u) => revisarSeccion({ dossierId: params.id, notaryId: u.id, ...payload }))
    )
    .handle("compartir", ({ params }) =>
      CurrentUser.use((u) => dossier.compartir({ unitId: params.id, actorId: u.id }))
    )
    .handle("exportar", ({ params }) =>
      CurrentUser.use((u) => dossier.exportar({ unitId: params.id, actorId: u.id })).pipe(
        Effect.map(({ nombreArchivo, pdf }) =>
          HttpServerResponse.uint8Array(pdf, {
            contentType: "application/pdf",
            headers: { "content-disposition": `attachment; filename="${nombreArchivo}"` }
          })
        )
      )
    )
    .handle("publico", ({ params }) => dossier.leerPublico(params.shareToken))
);

const ApiLive = HttpApiBuilder.layer(Api).pipe(
  Layer.provide(AuthLive),
  Layer.provide(DossierLive),
  Layer.provide(ProfileLive),
  Layer.provide(UsersLive),
  // `pipe` admite 20 pasos: un grupo nuevo se suma a uno que ya está.
  Layer.provide([PasskeysLive, WalletsLive]),
  Layer.provide(AperturasLive),
  Layer.provide(EncuestasLive),
  Layer.provide(MetricasLive),
  Layer.provide(NotificacionesLive),
  Layer.provide(AuditLive),
  Layer.provide(DisputasLive),
  Layer.provide(EvidenceLive),
  Layer.provide(StageLive),
  Layer.provide(CertifierLive),
  Layer.provide(ProjectLive),
  Layer.provide(DeveloperLive),
  Layer.provide(ContratosLive),
  Layer.provide(IdempotenciaLive),
  Layer.provide(AutorizacionLive),
  Layer.provide(PublicoLive)
);

type Ruta = {
  metodo: string;
  path: string;
  regla: Guard;
  clase: ClaseDeAgente;
  idempotente: boolean;
};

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
        clase: claseDe(mergedAnnotations),
        idempotente: endpoint.middlewares.has(Idempotencia)
      });
    }
  });
  return rutas;
}

/** El límite de `express.json()`: el HttpApi va antes del parser y lee su propio cuerpo. */
export const LIMITE_DEL_CUERPO = 100 * 1024;

/** El de un endpoint que recibe archivos es el `maxTotalSize` que declara su payload. */
function limiteDe(payload: HttpApiEndpoint.PayloadMap): number {
  for (const { encoding } of payload.values()) {
    if (encoding._tag === "Multipart" && encoding.limits?.maxTotalSize !== undefined) {
      return ByteSize.toNumberUnsafe(ByteSize.fromInputUnsafe(encoding.limits.maxTotalSize));
    }
  }
  return LIMITE_DEL_CUERPO;
}

/**
 * Qué pedidos atiende el HttpApi, con el límite de su cuerpo: el montaje los toma, y el inventario lo
 * cruza con los demás.
 */
export function atiendeElHttpApi(): (metodo: string, path: string) => number | undefined {
  const rutas = FindMyWay.make<number>();
  HttpApi.reflect(Api, {
    onGroup: () => {},
    onEndpoint: ({ endpoint }) => {
      rutas.on(endpoint.method as never, endpoint.path as never, limiteDe(endpoint.payload));
    }
  });
  return (metodo, path) => rutas.find(metodo as never, path)?.handler;
}

/**
 * El HttpApi montado dentro de Express (R3): atiende lo suyo y deja seguir lo demás. Va antes que
 * `express.json()`, que se comería el cuerpo, y por eso antes que Express: que ningún `/:id` suyo se
 * trague un path de Express lo cuida `rutasConGuards`. Del parser hereda el límite: un
 * `Content-Length` de más es el 413 de Express, y el cuerpo se lee con `MaxBodySize`. La sesión se
 * resuelve acá y no en el middleware, para correr el handler con el canal del audit a la vista
 * (`conAgente`): sin Express (R4), el canal pasa a ser un servicio.
 */
export function montarHttpApi(): RequestHandler {
  const nodeHandler = Effect.runSync(
    Effect.gen(function* () {
      const app = yield* HttpRouter.toHttpEffect(
        ApiLive.pipe(Layer.provide(HttpServer.layerServices))
      );
      // Los servicios de los casos se arman una vez, no por pedido: los mismos de `correr`.
      const servicios = yield* Layer.build(capaDeProduccion);
      return yield* NodeHttpServer.makeHandler(
        app.pipe(
          Effect.provideContext(servicios),
          Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(LIMITE_DEL_CUERPO))
        ),
        { scope: yield* Scope.Scope }
      );
    }).pipe(Scope.provide(Scope.makeUnsafe()))
  );

  const atiende = atiendeElHttpApi();

  return async function routerHttpApi(req, res, next) {
    const limite = atiende(req.method, req.path);
    if (limite === undefined) return next();
    if (Number(req.headers["content-length"]) > limite) {
      return res.status(413).json({ message: "request entity too large" });
    }
    const sesion = await sesionDesde(req.headers.authorization);
    const agente = "rechazo" in sesion ? undefined : sesion.agente;
    conAgente(agente, () => almacen.run(sesion, () => nodeHandler(req, res)));
  };
}
