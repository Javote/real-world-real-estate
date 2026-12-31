# SPEC-800 — R0: el spike de HttpApi

> R0 del [`PLAN-2026-12-01-stack-nuevo`](PLAN-2026-12-01-stack-nuevo.md), **la parte de HttpApi**
> (ítems 1, 3, 4 y 5 de su §5 R0), corrida el 2026-12-01 sobre `26e1c8a`. El spike fue descartable:
> vivió en un worktree que no se mergeó, y su código está en el [anexo](#anexo--el-código-del-spike)
> para que se pueda rehacer. **No cierra ninguna decisión de §1 del plan**: da los números con los
> que el dueño las cierra. El estado vive en [`README.md`](README.md).

## Qué se hizo

`GET /notary/dossiers/:id` (el piloto, `casos.leerPorId` real) y
`POST /projects/:id/stages/:stageId/evidence` (multipart, hasta 10 × 200 MB) definidos como un
`HttpApi` de Effect 4.1.7 con Effect Schema, con la regla de autorización de D-088 como anotación del
endpoint y el guard de hoy (`sesionDesde` + `autorizar`) dentro de un `HttpApiMiddleware` de
seguridad. Servidos de dos formas:

- **montado dentro de Express**, delante de la app de hoy (la forma de R3), con `makeHandler` de
  `@effect/platform-node` y un `FindMyWay` con las rutas del `HttpApi` para dejar seguir lo demás;
- **como servidor propio** (`HttpRouter.serve` + `NodeHttpServer`, la forma de R4).

Un test de Vitest contra la base de tests real (`spike-r0-httpapi.test.ts`, 10 casos) pidió lo mismo a
la app de hoy (oRPC) y a la montada con Effect.

## Lo que salió

### 1 · Versiones reales (npm, 2026-12-01)

| Paquete | Versión | Nota |
|---|---|---|
| `effect` | **4.1.7** | estable (`latest`); `4.0.0-rc` y `beta` quedaron atrás |
| `@effect/platform-node` | 4.1.7 | se versiona junto con `effect`; peer `redis` |
| `@effect/opentelemetry`, `@effect/vitest` | 4.1.7 | ídem |
| `@effect/platform` | 0.97.2 | **ya no se usa en 4.x**: lo absorbió `effect` (`effect/http`, `effect/http-api`) |
| `@effect/sql-kysely` | 0.48.0 | de la línea 3.x; no hay versión 4 |
| `@effect/tsgo` | 0.74.1 | |
| `better-auth` | 1.7.29 | cumple el piso ≥ 1.7.16 |
| `kysely` | 0.29.9 | `0.30.0-beta.2` en `next` |
| `kysely-codegen` | 0.20.0 | |
| `typescript` | 7.0.2 | |
| `vite-plus` | 1.8.0 | |

**Corrige al plan:** HttpApi no está en `effect/unstable/httpapi` sino en **`effect/http-api`**, y lo
HTTP en **`effect/http`**. El paquete trae `AGENTS.md` y `ai-docs/` con ejemplos de la 4.x: es la
referencia contra la que se escribe, no lo que sepa el agente de la 3.x.

### 4 · HttpApi sirviendo los dos endpoints

**El arnés se conserva.** Los 10 casos en verde:

| Pedido | oRPC hoy | HttpApi |
|---|---|---|
| dossier, notary | 200 | 200, **mismo cuerpo** (salvo `compiledAt`, que es el reloj) |
| `id` inválido, sin sesión | 401 | 401 |
| `id` inválido, investor | 403 | 403 |
| `id` inválido, notary | 400 | 400 |
| `id` que no existe | 404 | 404 |
| `/notary/kpis` y `/health` por la app montada | — | siguen de largo a oRPC y a Express |
| multipart sin sesión / sin membresía | — | 401 / 403, **antes de leer el cuerpo** |
| multipart con dos archivos | — | 200, tipo real por los primeros bytes y SHA-256 |

- **El guard corre antes del decode.** `HttpApiBuilder` envuelve con el middleware el decode de
  params, query y payload: 401 antes que 403 y 403 antes que 400 sale solo, como `guardOrpc`. El
  middleware recibe el `endpoint` y lee la regla con `Context.getOption(endpoint.annotations, …)`, y
  los params crudos de `HttpRouter.RouteContext`: lo que hoy es `meta.guard` entra sin cambiar
  `autorizar`.
- **Diferencias de cuerpo que R3 tiene que cerrar** (el arnés compara status, no cuerpos):
  - los errores de `Schema.TaggedError` suman `_tag`, y `defined` no coincide con el de oRPC en los
    del guard (oRPC dice `false`);
  - **el 400 de validación sale con cuerpo `{}`**, sin los `issues` que manda oRPC. Hace falta un
    middleware que traduzca `HttpApiSchemaError` a la forma de hoy, o aceptar el cambio de forma.
- **Montar dentro de Express funciona** con `makeHandler` + `FindMyWay`. El router de Effect no
  tiene "seguir de largo": sin el filtro, todo lo que no conoce es su 404.
- **El barrel `@effect/platform-node` no carga**: importa `NodeRedis`, cuyo peer `redis` no se instala
  (`auto-install-peers=false`). Se importa por módulo (`@effect/platform-node/NodeHttpServer`).
- **El OpenAPI sale en 3.1** con `security: bearer` y las respuestas 200/401/403/404 con schema,
  pero **sin el `pattern` de ids y hashes** (`type: string` a secas) y **sin el 400**. El reemplazo
  de `openapi-freshness.test.ts` (plan §4) lo tiene que mirar.

**La subida de 200 MB, Multer contra Effect** (mismo proceso, `curl` desde otro, PDF de 209.715.199
bytes, M-series local):

| | tiempo | RSS sobre la base | SHA-256 |
|---|---|---|---|
| Multer (hoy) | 1,7–1,9 s | +42 MB | ✅ |
| Multipart de HttpApi | 1,8–2,1 s | +35 MB | ✅ |

- **El multipart de HttpApi ya es streaming a disco** (`asMultipart` persiste cada parte en un
  directorio temporal con scope): no hace falta el `asMultipartStream` ni Multer.
- **El directorio temporal se borra al cerrar el request**: después de cada subida, incluidas las de
  200 MB, no quedó ningún archivo. Es la mitad de "ninguno deja archivo huérfano" (regla 10) sin
  código propio; la otra mitad, subir al storage, sigue siendo del handler.
- **`maxFileSize` cuenta los headers de la parte.** Con el tope exacto
  (`EVIDENCE_MAX_FILE_BYTES`), un PDF un byte más chico que 200 MB da **413 `FileTooLarge`**; Multer
  cuenta solo los bytes del archivo. El parser va con margen (+64 KiB en el spike) y el tope exacto
  lo mira el handler, que ya hace `stat` para hashear.

### 3 · Arranque (local, no Render)

Compilado con `tsc` como el deploy, `node` hasta que el puerto escucha, mediana de 9 corridas:

| Forma | Mediana | Rango |
|---|---|---|
| La API de hoy | 2,1 s | 1,7–2,5 s |
| La de hoy con el HttpApi montado adelante (R3) | **2,7 s** | 2,3–4,0 s |
| El HttpApi solo, con dos endpoints (R4) | 2,1 s | 1,7–2,6 s |

Importar `effect` + `effect/http` + `effect/http-api` + `NodeHttpServer` cuesta **~620 ms**; Express +
oRPC + Zod + helmet + Multer, **~270 ms**. Estimación para R4 con la API entera: **+0,35 s** sobre hoy;
durante R3, con las dos pilas cargadas, **+0,65 s**. En Render free (0,1 CPU) se multiplica: **falta
medirlo allá**, y eso pide un servicio de prueba (§Lo que queda).

### 5 · El peso en el navegador

Armado con el Vite de la web, minificado, con gzip:

| Cliente | kB gz |
|---|---|
| El de hoy (`src/api/cliente.ts`: `OpenAPILink` + contrato minificado) | **10,9** |
| `HttpApiClient` de Effect sobre el contrato del spike | **72,8** |

**+62 kB gz**, casi todo el runtime de Effect (`internal`, `http`, `http-api`, `SchemaAST`), no el
contrato. Sobre los 125,8 kB gz de JS inicial de hoy sería ~188 kB (+49%) si entra al JS inicial. En
la primera corrida dio 152 kB: el contrato importaba las constantes de `@plataforma/shared` por el
índice y entró Zod entero. **Un contrato de HttpApi en `shared` tiene que importar por subruta**,
como ya pide `packages/shared/CLAUDE.md` para el front.

## Lo que esto le cambia al plan

- **Decisión 4 (cómo habla la web con la API).** La condición que el plan dejó abierta ("el peso de
  Effect en el bundle") dio +62 kB gz. La alternativa que el plan nombraba —un cliente `fetch` fino
  que importa **solo los tipos** del contrato— no suma nada al bundle, y es lo que hace hoy
  `OpenAPILink` con el contrato minificado. **Recomendación: la web no usa `HttpApiClient`**; los
  consumidores Node (el MCP de `SPEC-701`, `reconcile.yml`) sí pueden. Lo decide el dueño.
- **R3** suma dos tareas: el middleware que da a los errores la forma de hoy (o la decisión de
  cambiarla) y el margen de `maxFileSize`.
- **R4** deja de necesitar la excepción de los uploads que el plan preveía: el multipart de Effect
  aguanta los 200 MB igual que Multer (a confirmar a través del rewrite, ítem 2).

## Lo que queda de R0

| Ítem del plan | Por qué no se hizo acá |
|---|---|
| 2 · el rewrite del static site hacia la API | pide dos servicios de prueba en Render: lo crea el dueño |
| 3 · el arranque **en Render free** | ídem; el número local está arriba |
| 6 · Vite+ con coverage 100 y TS 7 con `@effect/tsgo` | no es de HttpApi; va en su propia corrida |
| 7 · Better Auth verificando un hash de bcrypt | ídem |
| 8 · hosting de Postgres | ídem |

## Anexo — el código del spike

Se rehace con `pnpm --filter @plataforma/api add effect@4.1.7 @effect/platform-node@4.1.7`, estos
archivos en `apps/api/spike/r0/` y el test en `apps/api/test/`, y un alias de
`@plataforma/shared/evidence-rules` en `apps/api/vitest.config.mts` (el de hoy solo conoce el índice
y `contract`).

### `apps/api/spike/r0/contrato.ts`

```ts
// R0 del PLAN-2026-12-01-stack-nuevo: descartable. En R3 esto viviría en packages/shared.
import type { Guard } from "@plataforma/shared/contract";
import { Context, Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiSecurity,
  OpenApi
} from "effect/http-api";
import { EVIDENCE_MAX_FILE_BYTES, EVIDENCE_MAX_FILES } from "@plataforma/shared/evidence-rules";

const Cuid = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9]{23}$/));
const Sha256Hex = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));
const Txid = Schema.String.check(Schema.isPattern(/^[0-9a-fA-F]{64}$/));

export const DossierArtifact = Schema.Struct({
  kind: Schema.Literals(["stage", "evidence", "release"]),
  referenceId: Schema.String,
  label: Schema.String,
  sha256: Schema.NullOr(Sha256Hex),
  txid: Schema.NullOr(Txid)
});

export const Dossier = Schema.Struct({
  id: Cuid,
  unitId: Cuid,
  unitReference: Schema.String,
  projectId: Cuid,
  projectName: Schema.String,
  masterHash: Sha256Hex,
  compiledAt: Schema.Date,
  status: Schema.Literals(["compiled", "signed", "rejected"]),
  artifacts: Schema.Array(DossierArtifact),
  completeness: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  signatureTxid: Schema.NullOr(Txid),
  signedAt: Schema.NullOr(Schema.Date),
  rejectionNote: Schema.NullOr(Schema.String)
});

// El mismo cuerpo que manda oRPC hoy para un error declarado.
const cuerpoDeError = <C extends string>(code: C) => ({
  defined: Schema.Boolean,
  code: Schema.Literal(code),
  status: Schema.Number,
  message: Schema.String
});

export class NoEncontrado extends Schema.TaggedError<NoEncontrado>()(
  "NoEncontrado",
  cuerpoDeError("NOT_FOUND"),
  { httpApiStatus: 404 }
) {}
export class NoAutenticado extends Schema.TaggedError<NoAutenticado>()(
  "NoAutenticado",
  cuerpoDeError("UNAUTHORIZED"),
  { httpApiStatus: 401 }
) {}
export class Prohibido extends Schema.TaggedError<Prohibido>()(
  "Prohibido",
  cuerpoDeError("FORBIDDEN"),
  { httpApiStatus: 403 }
) {}

/** Lo que hoy es `meta.guard`: la regla de D-088, como anotación del endpoint. */
export class ReglaDeAcceso extends Context.Service<ReglaDeAcceso, Guard>()("propnexus/ReglaDeAcceso") {}

export type UsuarioActual = { id: string; email: string; role: string };
export class Usuario extends Context.Service<Usuario, UsuarioActual | null>()("propnexus/Usuario") {}

export class Autorizacion extends HttpApiMiddleware.Service<
  Autorizacion,
  { provides: Usuario; requires: never }
>()("propnexus/Autorizacion", {
  requiredForClient: true,
  security: { bearer: HttpApiSecurity.bearer },
  error: [NoAutenticado, Prohibido, NoEncontrado]
}) {}

const NOTARY_SOLO_ROL: Guard = { roles: ["admin", "notary"], acceso: "soloRol" };
const SUBE_EL_DEVELOPER: Guard = {
  roles: ["admin", "developer"],
  acceso: { proyecto: { param: "id" }, membresias: ["developer"] }
};

export const DossierApi = HttpApiGroup.make("dossier")
  .add(
    HttpApiEndpoint.get("porId", "/notary/dossiers/:id", {
      params: { id: Cuid },
      success: Dossier,
      error: NoEncontrado
    }).annotate(ReglaDeAcceso, NOTARY_SOLO_ROL)
  )
  .middleware(Autorizacion);

export const Recibido = Schema.Struct({
  index: Schema.Int,
  name: Schema.String,
  bytes: Schema.Number,
  mime: Schema.NullOr(Schema.String),
  sha256: Sha256Hex
});

export const EvidenciaApi = HttpApiGroup.make("evidencia")
  .add(
    HttpApiEndpoint.post("subir", "/projects/:id/stages/:stageId/evidence", {
      params: { id: Cuid, stageId: Cuid },
      payload: Schema.Struct({
        file: Schema.Array(Schema.Unknown),
        title: Schema.optional(Schema.String)
      }).pipe(
        HttpApiSchema.asMultipart({
          maxParts: EVIDENCE_MAX_FILES + 20,
          // El parser cuenta los headers de la parte: el tope exacto lo mira el handler.
          maxFileSize: EVIDENCE_MAX_FILE_BYTES + 64 * 1024,
          maxTotalSize: EVIDENCE_MAX_FILE_BYTES * EVIDENCE_MAX_FILES
        })
      ),
      success: Schema.Struct({ received: Schema.Array(Recibido) })
    }).annotate(ReglaDeAcceso, SUBE_EL_DEVELOPER)
  )
  .middleware(Autorizacion);

export class Api extends HttpApi.make("propnexus")
  .add(DossierApi)
  .add(EvidenciaApi)
  .prefix("/api/v1")
  .annotateMerge(OpenApi.annotations({ title: "PropNexus API (R0 spike)" })) {}
```

### `apps/api/spike/r0/servidor.ts`

```ts
// R0 del PLAN-2026-12-01-stack-nuevo: descartable.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { createServer } from "node:http";
// Por módulo: el barrel carga NodeRedis, y su peer `redis` no se instala (auto-install-peers=false).
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { detectarTipoDeEvidencia, EVIDENCE_SIGNATURE_BYTES } from "@plataforma/shared";
import { Context, Effect, Exit, Layer, Option, Scope } from "effect";
import { FindMyWay, HttpRouter, HttpServer, HttpServerRequest, Multipart } from "effect/http";
import { HttpApi, HttpApiBuilder } from "effect/http-api";
import type { RequestHandler } from "express";
import { db } from "../../src/lib/db.js";
import { autorizar, type LectorDeParam, sesionDesde } from "../../src/middlewares/auth.js";
import * as casos from "../../src/modules/dossier/casos.js";
import {
  Api,
  Autorizacion,
  NoAutenticado,
  NoEncontrado,
  Prohibido,
  ReglaDeAcceso,
  Usuario
} from "./contrato.js";

const deps = { db, clock: () => new Date() };

const noAutenticado = (message: string) =>
  new NoAutenticado({ defined: true, code: "UNAUTHORIZED", status: 401, message });

// El guard de hoy (`guardOrpc`), con la regla leída de la anotación del endpoint. Corre antes de
// decodificar params y payload: 401 antes que 403 y 403 antes que 400.
const AutorizacionLive = Layer.succeed(Autorizacion)({
  bearer: (handler, { endpoint }) =>
    Effect.gen(function* () {
      const regla = Context.getOption(endpoint.annotations, ReglaDeAcceso);
      if (Option.isNone(regla)) return yield* Effect.die(new Error("endpoint sin regla"));
      if ("sinSesion" in regla.value) return yield* Effect.provideService(handler, Usuario, null);

      const request = yield* HttpServerRequest.HttpServerRequest;
      const sesion = yield* Effect.promise(() => sesionDesde(request.headers.authorization));
      if ("rechazo" in sesion) return yield* noAutenticado(sesion.rechazo);

      const ruta = yield* HttpRouter.RouteContext;
      const leer: LectorDeParam = (param) =>
        ruta.params[param] ?? { ok: false, status: 400, message: `Missing or invalid "${param}"` };
      const resultado = yield* Effect.promise(() => autorizar(sesion, leer, regla.value as never));
      if ("rechazo" in resultado) return yield* noAutenticado(resultado.rechazo);
      const { usuario, veredicto } = resultado;
      if (!veredicto.ok) {
        const { status, message } = veredicto;
        if (status === 404)
          return yield* new NoEncontrado({ defined: true, code: "NOT_FOUND", status, message });
        return yield* new Prohibido({ defined: true, code: "FORBIDDEN", status: 403, message });
      }
      return yield* Effect.provideService(handler, Usuario, usuario);
    })
});

const DossierLive = HttpApiBuilder.group(Api, "dossier", (handlers) =>
  handlers.handle("porId", ({ params }) =>
    Effect.gen(function* () {
      const r = yield* Effect.promise(() => casos.leerPorId(deps, params.id));
      if (!r.ok) {
        return yield* new NoEncontrado({
          defined: true,
          code: "NOT_FOUND",
          status: 404,
          message: "Dossier not found"
        });
      }
      return r.value;
    })
  )
);

async function huella(path: string) {
  const fh = await open(path);
  try {
    const cabecera = Buffer.alloc(EVIDENCE_SIGNATURE_BYTES);
    await fh.read(cabecera, 0, EVIDENCE_SIGNATURE_BYTES, 0);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream("", { fd: fh.fd, autoClose: false, start: 0 })) {
      hash.update(chunk as Buffer);
    }
    return {
      mime: detectarTipoDeEvidencia(cabecera),
      sha256: hash.digest("hex"),
      bytes: (await stat(path)).size
    };
  } finally {
    await fh.close();
  }
}

const EvidenciaLive = HttpApiBuilder.group(Api, "evidencia", (handlers) =>
  handlers.handle("subir", ({ payload }) =>
    Effect.gen(function* () {
      const archivos = payload.file.filter(Multipart.isPersistedFile);
      const received = [];
      for (const [index, f] of archivos.entries()) {
        const h = yield* Effect.promise(() => huella(f.path));
        received.push({ index, name: f.name, ...h });
      }
      return { received };
    })
  )
);

export const ApiLive = HttpApiBuilder.layer(Api, { openapiPath: "/api/v1/openapi.json" }).pipe(
  Layer.provide([DossierLive, EvidenciaLive]),
  Layer.provide(AutorizacionLive),
  Layer.provide(NodeServices.layer)
);

/** Las rutas que son del HttpApi, para dejar seguir a Express con todo lo demás. */
function rutasDelApi() {
  const router = FindMyWay.make<true>();
  router.on("GET", "/api/v1/openapi.json", true);
  HttpApi.reflect(Api, {
    onGroup: () => {},
    onEndpoint: ({ endpoint }) => router.on(endpoint.method, endpoint.path as never, true)
  });
  return router;
}

/** El HttpApi montado dentro de Express (R3): atiende lo suyo y llama a `next()` con lo demás. */
export async function montarEnExpress(): Promise<{
  handler: RequestHandler;
  cerrar: () => Promise<void>;
}> {
  const scope = Scope.makeUnsafe();
  const nodeHandler = await Effect.runPromise(
    Effect.gen(function* () {
      const app = yield* HttpRouter.toHttpEffect(
        ApiLive.pipe(Layer.provide(HttpServer.layerServices))
      );
      return yield* NodeHttpServer.makeHandler(app, { scope });
    }).pipe(Scope.provide(scope))
  );
  const rutas = rutasDelApi();
  return {
    handler: function routerEffect(req, res, next) {
      if (!rutas.find(req.method, req.path)) return next();
      nodeHandler(req, res);
    },
    cerrar: () => Effect.runPromise(Scope.close(scope, Exit.void))
  };
}

/** El HttpApi como servidor propio (R4). */
export const ServidorLive = (port: number) =>
  HttpRouter.serve(ApiLive).pipe(Layer.provide(NodeHttpServer.layer(createServer, { port })));
```

### `apps/api/test/spike-r0-httpapi.test.ts`

```ts
// R0 del PLAN-2026-12-01-stack-nuevo: descartable. El HttpApi montado delante de la app de hoy,
// contra lo que contesta oRPC para los mismos requests.
import { appendFileSync } from "node:fs";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { montarEnExpress } from "../spike/r0/servidor.js";
import app from "../src/app.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";

const login = async (f: { email: string; password: string }) =>
  (await request(app).post("/api/v1/auth/login").send(f)).body.token as string;

let conEffect: express.Express;
let cerrar: () => Promise<void>;
let notario: string;
let investor: string;
let dev: string;
let dossierId: string;
let projectId: string;
let stageId: string;
const bitacora = (...xs: unknown[]) =>
  process.env.SPIKE_LOG && appendFileSync(process.env.SPIKE_LOG, `${JSON.stringify(xs)}\n`);
const NO_EXISTE = "zzzzzzzzzzzzzzzzzzzzzzzz";

beforeAll(async () => {
  const montado = await montarEnExpress();
  cerrar = montado.cerrar;
  conEffect = express();
  conEffect.use(montado.handler);
  conEffect.use(app);

  notario = await login(FIXTURES.notario);
  investor = await login(FIXTURES.investor);
  dev = await login(FIXTURES.activo);

  const unidad = await db
    .selectFrom("Unit")
    .select("id")
    .where("unitReference", "=", FIXTURES.unidad.unitReference)
    .executeTakeFirstOrThrow();
  dossierId = (
    await request(app)
      .get(`/api/v1/investor/units/${unidad.id}/dossier`)
      .set("Authorization", `Bearer ${investor}`)
  ).body.id;
  const proyecto = await db
    .selectFrom("Project")
    .select("id")
    .where("slug", "=", FIXTURES.proyecto.slug)
    .executeTakeFirstOrThrow();
  projectId = proyecto.id;
  stageId = "s0000000000000000000000a";
});

afterAll(async () => {
  await cerrar();
  await db.destroy();
});

async function losDos(path: string, token?: string) {
  const pedir = (a: express.Express) => {
    const r = request(a).get(path);
    return token ? r.set("Authorization", `Bearer ${token}`) : r;
  };
  const [hoy, nuevo] = await Promise.all([pedir(app), pedir(conEffect)]);
  bitacora(`\n${path} token=${Boolean(token)}`, {
    hoy: [hoy.status, hoy.body],
    effect: [nuevo.status, nuevo.body]
  });
  return { hoy, nuevo };
}

describe("GET /notary/dossiers/:id — oRPC contra HttpApi", () => {
  it("el camino feliz devuelve el mismo cuerpo", async () => {
    const { hoy, nuevo } = await losDos(`/api/v1/notary/dossiers/${dossierId}`, notario);
    expect(nuevo.status).toBe(200);
    expect({ ...nuevo.body, compiledAt: null }).toEqual({ ...hoy.body, compiledAt: null });
  });

  it("sin sesión, 401 aunque el id sea inválido", async () => {
    const { hoy, nuevo } = await losDos("/api/v1/notary/dossiers/MAL");
    expect([hoy.status, nuevo.status]).toEqual([401, 401]);
  });

  it("otro rol, 403 aunque el id sea inválido", async () => {
    const { hoy, nuevo } = await losDos("/api/v1/notary/dossiers/MAL", investor);
    expect([hoy.status, nuevo.status]).toEqual([403, 403]);
  });

  it("id mal formado con el rol correcto, 400", async () => {
    const { hoy, nuevo } = await losDos("/api/v1/notary/dossiers/MAL", notario);
    expect([hoy.status, nuevo.status]).toEqual([400, 400]);
  });

  it("id que no existe, 404", async () => {
    const { hoy, nuevo } = await losDos(`/api/v1/notary/dossiers/${NO_EXISTE}`, notario);
    expect([hoy.status, nuevo.status]).toEqual([404, 404]);
  });

  it("lo que no es del HttpApi sigue de largo a Express y a oRPC", async () => {
    const r = await request(conEffect).get("/api/v1/notary/kpis").set("Authorization", `Bearer ${notario}`);
    expect(r.status).toBe(200);
    expect((await request(conEffect).get("/health")).status).toBe(200);
  });

  it("publica su OpenAPI", async () => {
    const r = await request(conEffect).get("/api/v1/openapi.json");
    expect(r.status).toBe(200);
    expect(Object.keys(r.body.paths)).toEqual(
      expect.arrayContaining(["/api/v1/notary/dossiers/{id}", "/api/v1/projects/{id}/stages/{stageId}/evidence"])
    );
  });
});

describe("POST evidencia multipart — HttpApi", () => {
  const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(1024, 7)]);
  const ruta = () => `/api/v1/projects/${projectId}/stages/${stageId}/evidence`;

  it("sin sesión, 401 antes de leer el cuerpo", async () => {
    const r = await request(conEffect).post(ruta()).attach("file", pdf, "a.pdf");
    expect(r.status).toBe(401);
  });

  it("sin membresía de developer, 403", async () => {
    const r = await request(conEffect)
      .post(ruta())
      .set("Authorization", `Bearer ${investor}`)
      .attach("file", pdf, "a.pdf");
    bitacora("\n403 multipart", r.status, r.body);
    expect(r.status).toBe(403);
  });

  it("recibe dos archivos a disco, con su tipo real y su hash", async () => {
    const r = await request(conEffect)
      .post(ruta())
      .set("Authorization", `Bearer ${dev}`)
      .field("title", "Acta")
      .attach("file", pdf, "a.pdf")
      .attach("file", Buffer.from("no soy un pdf"), "b.pdf");
    bitacora("\nmultipart", r.status, JSON.stringify(r.body));
    expect(r.status).toBe(200);
    expect(r.body.received.map((x: { mime: string | null }) => x.mime)).toEqual([
      "application/pdf",
      null
    ]);
  });
});
```

### `apps/api/spike/r0/medir-multipart.ts`

```ts
// R0: un archivo de N MB por Multer (hoy) o por el multipart de HttpApi, en este proceso; curl sube
// desde otro. Uso: tsx spike/r0/medir-multipart.ts <multer|effect> <archivo> <dbCopia>
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { promisify } from "node:util";

const [modo, archivo, base] = process.argv.slice(2) as [string, string, string];
process.env.DATABASE_URL = `file:${base}`;
process.env.JWT_SECRET = "spike-r0";
process.env.UPLOAD_DIR = `${process.env.TMPDIR ?? "/tmp"}/spike-r0-uploads`;

const PORT = 4123;
let pico = 0;
const muestreo = setInterval(() => {
  pico = Math.max(pico, process.memoryUsage().rss);
}, 20);
const mb = (b: number) => Math.round(b / 1024 / 1024);

async function sha(path: string) {
  const h = createHash("sha256");
  for await (const c of createReadStream(path)) h.update(c as Buffer);
  return h.digest("hex");
}

async function arrancar(): Promise<{ ruta: string; token: string; parar: () => Promise<void> }> {
  const { db } = await import("../../src/lib/db.js");
  const { signToken } = await import("../../src/lib/jwt.js");
  const dev = await db
    .selectFrom("User")
    .select(["id", "email", "role"])
    .where("email", "=", "dev@test.local")
    .executeTakeFirstOrThrow();
  const proyecto = await db
    .selectFrom("Project")
    .select("id")
    .where("slug", "=", "torre-test")
    .executeTakeFirstOrThrow();
  const token = signToken({ userId: dev.id, email: dev.email, role: dev.role } as never);
  const ruta = `/api/v1/projects/${proyecto.id}/stages/s0000000000000000000000a/evidence`;

  if (modo === "multer") {
    const express = (await import("express")).default;
    const { uploadEvidenceFiles } = await import("../../src/lib/upload.js");
    const app = express();
    app.post(ruta, uploadEvidenceFiles, async (req, res) => {
      const files = (req.files ?? []) as Express.Multer.File[];
      res.json({ received: await Promise.all(files.map(async (f) => ({ sha256: await sha(f.path) }))) });
    });
    const server = app.listen(PORT);
    return { ruta, token, parar: async () => void server.close() };
  }

  const { Effect, Fiber, Layer } = await import("effect");
  const { ServidorLive } = await import("./servidor.js");
  const fiber = Effect.runFork(Layer.launch(ServidorLive(PORT)));
  await new Promise((r) => setTimeout(r, 300));
  return { ruta, token, parar: () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => {}) };
}

const { ruta, token, parar } = await arrancar();
await new Promise((r) => setTimeout(r, 200));
global.gc?.();
const base0 = process.memoryUsage().rss;
pico = base0;
const t0 = performance.now();
const { stdout } = await promisify(execFile)("curl", [
  "-s", "-w", "\n%{http_code}",
  "-H",
  `Authorization: Bearer ${token}`,
  "-F",
  `file=@${archivo};type=application/pdf`,
  `http://127.0.0.1:${PORT}${ruta}`
]);
const ms = Math.round(performance.now() - t0);
clearInterval(muestreo);
console.log(
  JSON.stringify({ modo, ms, rssBaseMB: mb(base0), rssPicoMB: mb(pico), deltaMB: mb(pico - base0), respuesta: stdout.slice(0, 160) })
);
await parar();
process.exit(0);
```

### `apps/api/spike/r0/arranque.ts`

```ts
// R0: ms desde que arranca el proceso hasta que el puerto escucha. Uso: node arranque.js <hoy|montado|solo>
import { createServer } from "node:http";

const modo = process.argv[2];
const PORT = 4124;
const listo = () => {
  console.log(JSON.stringify({ modo, msHastaEscuchar: Math.round(performance.now()) }));
  process.exit(0);
};

if (modo === "solo") {
  const { Effect, Layer } = await import("effect");
  const { HttpRouter } = await import("effect/http");
  const NodeHttpServer = await import("@effect/platform-node/NodeHttpServer");
  const { ApiLive } = await import("./servidor.js");
  const server = createServer();
  server.once("listening", listo);
  Effect.runFork(
    Layer.launch(
      HttpRouter.serve(ApiLive).pipe(Layer.provide(NodeHttpServer.layer(() => server, { port: PORT })))
    )
  );
} else {
  const express = (await import("express")).default;
  const app = (await import("../../src/app.js")).default;
  const raiz = express();
  if (modo === "montado") {
    const { montarEnExpress } = await import("./servidor.js");
    raiz.use((await montarEnExpress()).handler);
  }
  raiz.use(app);
  raiz.listen(PORT, listo);
}
```

### `apps/api/spike/r0/cliente-web.ts`

```ts
// R0: lo mínimo que la web necesitaría para llamar al HttpApi con el cliente de Effect.
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient, HttpApiMiddleware } from "effect/http-api";
import { Api, Autorizacion } from "./contrato.js";

const AutorizacionCliente = HttpApiMiddleware.layerClient(Autorizacion, ({ next, request }) =>
  next(HttpClientRequest.bearerToken(request, sessionStorage.getItem("t") ?? ""))
);

export const leerDossier = (id: string) =>
  Effect.gen(function* () {
    const cliente = yield* HttpApiClient.make(Api, { baseUrl: window.location.origin });
    return yield* cliente.dossier.porId({ params: { id } });
  }).pipe(
    Effect.provide(Layer.mergeAll(AutorizacionCliente, FetchHttpClient.layer)),
    Effect.runPromise
  );
```
