# Plan — llevar la app al stack de la guía del 2026-12-01

> Pedido por el dueño el 2026-12-01: armar el plan para refactorizar la app con el *Stack
> TypeScript: guía detallada* de esa fecha (Vite+, TS 7, TanStack Start, Effect 4, Effect Schema,
> HttpApi, Better Auth, Postgres + kysely-codegen, shadcn sobre React Aria, TanStack Form/Table,
> Paraglide, Oxlint). **Es un plan, no un mandato.** No arranca hasta que el dueño cierre las
> decisiones de §1. El estado de cada fase, una vez aprobado, vive en [`README.md`](README.md), no
> acá.
>
> **Las versiones y las APIs que se nombran son las de la guía**, sin verificar contra los paquetes
> publicados en esta sesión. Verificarlas es el trabajo de R0.

## 0 · De dónde parte

Medido el 2026-12-01 sobre `9db7475`:

| Frente | Hoy | Tamaño |
|---|---|---|
| `apps/api` | Express 5 de carcasa + oRPC 1.15.2 + Zod 4, ESM (D-102). 19 routers Express viejos y 4 módulos con la forma nueva (`dossier`, `disputas`, `encuestas`, `metricas`), 21 procedimientos en el contrato | 85 archivos, 10.899 líneas |
| tests de la API | Vitest 4 + supertest contra una SQLite migrada con el runner real | 138 archivos (82 con supertest), 22.484 líneas |
| `apps/web` | TanStack Router SPA + Query, static site (D-065), shadcn con base Radix (`radix-ui` en **un** archivo), diccionario propio es-AR/en-US | 249 archivos, 32.487 líneas; 51 rutas, 60 componentes de dominio, 7 `<form>`, 0 `<table>`; `useTranslation` en 52 archivos; 93 archivos de test |
| `packages/shared` | Zod + `@orpc/contract`, la FSM, `evidence-rules`, `ERROR_CODES` | 70 archivos, 4.780 líneas; Zod en 45 archivos de todo el repo, oRPC en 14 |
| `packages/cardano` | `AnchorPort`, Lucid Evolution 0.6.2 (atado a Node: `node:fs`, `node:crypto`, WASM) | 18 archivos, 2.971 líneas |
| datos | Kysely 0.29.5 sobre libSQL; Turso en producción (Preprod y el piloto de mainnet, D-106); 16 migraciones; `changes()` de SQLite en 10 lugares del dominio | 873 líneas de SQL |
| toolchain | pnpm 9.15, Node 22.23.4, TS 6.0.3, Biome 2.5, Vitest 4.1, coverage 100 en las cuatro partes | — |
| deploy | Render free: API como servicio Node, web como static site, dos Blueprints (Preprod y mainnet) | — |

**Lo que está en vuelo y este plan toca:** la Fase 2 (`SPEC-611`): A4 (`SPEC-616`) arrancó hoy y
A5 (`SPEC-617`) está sin empezar. Las máquinas de estado (`PLAN-2026-12-01-maquinas-de-estado`):
M0–M2 en `main`, M3–M9 pendientes. `SPEC-222` (PWA) en su rama sin mergear.

## 1 · Las decisiones que el plan pide, y la que no espera

| # | Pregunta | Recomendación | Por qué |
|---|---|---|---|
| **1** | **¿Se frena A4/A5 ya?** | **Sí, apenas se apruebe el plan.** `SPEC-616` y `SPEC-617` quedan suspendidas y las reemplaza R3 | A4 mueve cada módulo de Express a oRPC + Zod, y R3 lo vuelve a mover a HttpApi + Effect Schema. Hacer las dos es migrar 7 módulos dos veces. Lo que A4 deja (`rules.ts`, `queries.ts`, `casos.ts` con `Result`) sobrevive casi 1:1 en Effect; lo que muere es el contrato oRPC/Zod. Mientras el dueño decide, A4 puede seguir con `notification` y `audit`, que son chicos |
| **2** | ¿Las máquinas de estado van antes? | **Sí: M3–M9 antes de R1.** | Son bugs con el piloto de mainnet en vivo, viven en SQL y sobreviven a cualquier stack. R1 toca los imports de ~270 archivos de test: hacerlo en medio de M3–M9 es pelear contra los conflictos |
| **3** | ¿TanStack Start (un deployable) o web estática + API aparte? | **Web estática + API aparte, como hoy** (dueño, 2026-12-01: la web no se duerme). La web sigue siendo TanStack Router SPA en un static site (D-065 queda en pie). La API deja Express y pasa a ser un **HttpApi de Effect sobre su propio servidor Node** (`@effect/platform-node`), en el mismo servicio y la misma URL de hoy. **Start no entra** | En Render free, un servicio con la web adentro se duerme a los 15 min y la primera visita espera el arranque en frío antes de ver algo; el static site no se duerme nunca. La guía prevé este caso ("Router + backend aparte" con consumidores externos o PWA) y acá están los dos: la verificación con `curl`, `reconcile.yml`, el MCP de `SPEC-701` y el shell offline de `SPEC-222`. Sin web adentro, Start no le aporta nada a la API, y sin Nitro desaparece el riesgo de meter Lucid (WASM, `node:*`) en su bundle |
| **4** | ¿Cómo habla la web con la API? | **Con `HttpApiClient` sobre los paths REST de M2-D5, detrás de `port.ts`**, en lo posible por el mismo origen: una regla de *rewrite* del static site manda `/api/*` al servicio de la API (R0 lo mide) | La guía misma lo dice: con consumidores externos desde el día uno, un solo estilo de API. Acá los hay por tesis (verificar con `curl`, D-066), por `reconcile.yml` y por el MCP de `SPEC-701`. Dos adaptadores (server functions + HttpApi) sobre ~80 endpoints es duplicar. Condición: el peso de Effect en el bundle. **R0 lo midió: +62 kB gz** ([`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md) §5), y propone que la web siga con un cliente `fetch` que importa solo los tipos del contrato; `HttpApiClient` queda para los consumidores Node |
| **5** | ¿Postgres? | **Sí, pero último (R7) y con su propia aprobación.** Hasta entonces, Kysely sobre Turso y `kysely-codegen` contra SQLite | Es la fase más cara y riesgosa: dos bases vivas, una con el piloto de mainnet. Lo que gana es real y de hoy: transacciones de verdad y `UPDATE … RETURNING` en una CTE en vez de `changes()` en un lote, sin el `LibsqlDialect` propio ni el `SqliteTypeCoercionPlugin`. Pero el free tier condiciona el hosting (R0) |
| **6** | ¿La sesión pasa a cookies (Better Auth)? | **Depende del rewrite.** Si R0 muestra que pasa `POST`, `Cookie` y `Set-Cookie`: cookie de primera parte, y eso cierra `SPEC-606`. Si no: Better Auth con la sesión por header (plugin `bearer`), como el JWT de hoy, y `SPEC-606` sigue abierta. En los dos casos, los hashes siguen en **bcrypt cost 10** (regla 4, D-046) con el `hash`/`verify` propio de Better Auth | Sin rewrite, web y API son dos subdominios de `onrender.com`, que está en la Public Suffix List: una cookie de la API sería de terceros y Safari la bloquea. Mantener bcrypt evita resetear las passwords de Preprod y de mainnet |
| **7** | ¿Uploads por el servidor (como hoy) o URLs firmadas directo a R2? | **Por el servidor en R4**, con el multipart de Effect a disco. Las URLs firmadas quedan como estaban: después de mainnet | Cambiar transporte y flujo de subida a la vez junta dos riesgos. Se adelanta la subida directa (la API firma la URL, el navegador sube a R2 y la API hashea desde R2, D-027) si R0 muestra que no pasan 200 MB (D-106) por el multipart de Effect o por el rewrite |
| **8** | ¿Node 26 LTS? | **Sí, en R1** | Lo pide la guía (Kysely 0.29, pnpm 11 y Better Auth piden ≥ 22); en Render es `NODE_VERSION` y `.nvmrc` |
| **9** | ¿La accesibilidad bloquea CI (la guía) o no (`SPEC-112`)? | **Sigue sin bloquear** hasta que el dueño cambie `SPEC-112`; Oxlint `jsx-a11y` entra en R1 como aviso | No mezclar una decisión de producto con una migración |

## 2 · Lo que la guía pide y este repo no adopta

La guía es para proyectos nuevos. Acá mandan `docs/` (inmutable, D-022) y las reglas duras: lo que
choca con ellos se adapta y queda escrito.

| La guía dice | Acá | Motivo |
|---|---|---|
| TanStack Start por defecto, con la API en una server route | **TanStack Router SPA en un static site + la API aparte** | Decisión 3 de §1: la web no se duerme |
| La app autenticada bajo un prefijo `/app` | **Los paths de M2-D5 no se mueven** (`/investor/*`, `/developer/*`, …) | Path y test ID son criterio de aceptación de M2-D5. `/app` sirve para separar lo prerenderizado de lo que corre en el cliente, y en una SPA estática todo corre en el cliente. `start_url` de la PWA: el panel por rol |
| Tests por rol y nombre, nunca por test ID | **Las dos cosas**: los test IDs de M2-D5 siguen (regla 4 del loop) y lo nuevo consulta por rol | Los test IDs son evidencia que pide el SOM |
| IDs UUIDv7 generados en el cliente | **`cuid2` se queda** | El id del stage **es** el `stage_ref` on-chain (D-058): cambiarlo rompe el hilo de cada etapa anclada |
| Mercado Pago, servicio `Payments` | **No aplica** | La plataforma no administra fondos (D-021, D-070) |
| React Email + Resend, servicio `Mailer` | **No hasta que haga falta** | Hoy no se manda ningún mail (0 usos). Las notificaciones son in-app. Si Better Auth pide verificación de email, se decide ahí |
| Password con el hash por defecto de Better Auth | **bcrypt cost 10** | Regla 4 |
| Server functions como transporte normal | **HttpApi con paths literales** | Decisión 4 de §1, D-066 |
| Tabla de render, prerender y SSR por ruta | **No aplica**: todo se renderiza en el cliente y el static site sirve el shell. Si algún día se quiere la vista previa OG del dossier público, una página prerenderizada aparte (lo que D-065 ya preveía) | No hay SEO que ganar en una app de cuatro roles |
| TanStack Table en los listados | **Solo donde una pantalla lo necesite** | Hoy no hay ninguna `<table>`: los listados son cards (M2-D3). No se introduce un componente que M2-D3 no define |
| Kysely solo ESM / `0.30` en beta | `^0.29.5` como hoy | — |

## 3 · El destino

```
Navegador
  React 19 · TanStack Router (SPA) · Query · Form
  components/ui = shadcn base React Aria + los tokens de M2-D3 · Paraglide (es-AR, en-US)
        │  servido por el static site de Render: no se duerme nunca (D-065)
        │  port.ts → HttpApiClient  (mismos paths REST de M2-D5)
        │  /api/* → rewrite del static site al servicio de la API (si R0 lo confirma)
        ▼
apps/api: servidor HTTP de Effect sobre Node (Render free, el mismo servicio y la misma URL)
  /api/v1/*    → HttpApi (contrato en packages/shared, OpenAPI 3.1)
  auth         → Better Auth (cookie o bearer, bcrypt 10, plugin admin con los 5 roles)
  /health
        │
        ▼
Servicios de Effect (la lógica, una sola vez)
  Config · Db (Kysely) · Storage (disco/S3-R2) · Anchor (AnchorPort) · Clock
  CurrentUser + políticas de membresía · Audit · Notify
        │
        ▼
Turso/libSQL → (R7) Postgres · R2 · Blockfrost (Lucid, solo Node) · OTel → Grafana · Sentry
```

**Lo que no se mueve en ninguna fase:** `contracts/` (Aiken), la FSM en `shared` espejada en Aiken
(regla 9), `evidence-rules.ts` como fuente única (regla 10), el `AnchorPort` y sus dos adaptadores
(D-014), la reconciliación al leer (D-077), el anclaje con reclamo, el audit append-only, las
claves de traducción desde el backend (regla 15) y la wallet y su clave (🔴, nadie las toca).

**`packages/` y `apps/` quedan como hoy (D-055):** dos deployables, `apps/web` (static site) y
`apps/api` (servicio Node), y el contrato en `packages/shared`. Ninguna fase cambia una URL pública.

## 4 · El arnés que no cambia

Es el de `SPEC-611`, y por la misma razón: es lo que permite migrar sin big-bang. **Cada commit deja
la app andando, con CI en verde.**

- los tests de HTTP de `apps/api/test/` sin mocks: cambia el helper que arma el request, no los
  cuerpos de los tests;
- la `MATRIZ` de `route-guards.test.ts`, que no cambia ni un carácter; 401 antes que 403 y 403
  antes que 400;
- las specs de Playwright con los test IDs de M2-D5;
- coverage 100 en las cuatro partes TypeScript, sin `v8 ignore`;
- el contrato de `render.yaml`/`render.mainnet.yaml` (D-076).

**Lo que sí cambia, a propósito:** `openapi-freshness.test.ts` deja de comparar con lo que generaba
oRPC en R3. Su reemplazo compara **la semántica** (path, método, códigos, forma de los cuerpos) del
OpenAPI de HttpApi contra el de hoy, una vez, y después vuelve a ser byte a byte contra sí mismo.
La evidencia de M3 sigue congelada (D-103).

## 5 · Las fases

Cada fase tiene su spec antes de arrancar (serie `8xx`, registrada en el README en el mismo commit),
su gate de salida y su nivel. Entre fases, el dueño puede frenar: cada una deja la app en un estado
estable y completo.

| Fase | Qué | Nivel | Depende de |
|---|---|---|---|
| **R0** | Spike descartable y las decisiones de §1 | — | nada |
| **R1** | Toolchain: pnpm 11, Node 26, TS 7, Vite+ (Oxlint, Oxfmt, Vitest 5) | 🟡 (CI/deploy) | M3–M9, R0 |
| **R2** | Los cimientos de Effect en la API y el piloto `dossier` | 🟡 | R1 |
| **R3** | El contrato en Effect Schema + HttpApi, módulo por módulo, todavía dentro de Express | 🟡 | R2 aprobado |
| **R4** | La API sin Express: HttpApi sobre el servidor de Effect, y el rewrite del static site | 🟡 | R3 |
| **R5** | Better Auth | 🟡 (auth) | ~~R4~~ R2/R3 en paralelo, con la sesión por header (D-108) |
| **R6** | La web por dentro: React Aria, TanStack Form, Paraglide | 🟢 | R1; en paralelo con R2–R5 |
| **R7** | Postgres | 🟡 | R5, y su propia aprobación |

### R0 — Spike y decisiones

> **La parte de HttpApi (ítems 1, 3 local, 4 y 5) está hecha:** [`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md).

En una rama que **no se mergea**. Responde con números, no con impresiones:

1. **Versiones reales** de todo lo de la guía, y que cada una cumpla su piso de seguridad
   (`better-auth` ≥ 1.7.16, Kysely 0.29.x).
2. **El rewrite del static site hacia la API**, con dos servicios de prueba en Render free. La página
   de Render (`render.com/docs/redirects-rewrites`, leída el 2026-12-01) documenta que el destino
   puede ser una URL externa completa, con comodín, sin redirigir al navegador, y que un archivo
   existente gana sobre la regla. **No documenta** métodos, headers ni límites. Hay que medir: `POST`
   y `PATCH` con body JSON, `Cookie` y `Set-Cookie`, `Authorization`, un 4xx con su JSON, un multipart
   de 200 MB, el tiempo máximo antes de cortar (la API dormida tarda ~1 min en contestar) y si
   `X-Forwarded-For` llega para el rate limit (D-045). Esto decide la sesión (decisión 6) y la subida
   (decisión 7).
3. **HttpApi sobre `@effect/platform-node` en Render free**: el arranque en frío contra el de hoy, con
   `packages/cardano` compilado con `tsc` como ahora (sin bundle, Lucid no cambia).
4. **HttpApi sirviendo dos endpoints de M2-D5** (uno del dossier y `POST` de evidencia multipart de
   200 MB en streaming a disco), con su OpenAPI, montado dentro de Express y como servidor propio.
5. **El peso de Effect en el navegador**: `HttpApiClient` + Schema contra el JS inicial de hoy
   (125,8 kB gz, README Fase 1 ítem 5). Si sube más de lo que el dueño acepte, la web usa un cliente
   `fetch` fino que importa **solo los tipos** del contrato.
6. **Vite+ con coverage v8 al 100** y una sola copia de Vitest (`pnpm why vitest`), y TS 7 con
   `@effect/tsgo` sobre el repo entero.
7. **Better Auth verificando un `passwordHash` de bcrypt existente** sobre una copia de la base.
   **Hecho el 2026-12-02 (B0):** [`SPEC-801`](SPEC-801-b0-el-spike-de-better-auth.md).
8. **Hosting de Postgres compatible con D-040** (free, en `us-west-2` junto a Render, sin vencimiento):
   candidatos a medir, no a suponer. El Postgres free de Render vencía a los 30 días la última vez
   que se miró: verificarlo.

**Gate:** las decisiones de §1 cerradas por el dueño y escritas como D-1xx.

### R1 — Toolchain, sin cambio de runtime

- **pnpm 11** con `catalog` en `pnpm-workspace.yaml`: los `overrides` de `package.json` y el
  `.npmrc` (`auto-install-peers=false`, `strict-peer-dependencies=false`) se mudan ahí en el mismo
  commit (la trampa de `CLAUDE.md` raíz). `allowBuilds` reemplaza `onlyBuiltDependencies`
  (`bcrypt`, `libsql`, `esbuild`, …). `minimumReleaseAge` queda en su default.
- **Node 26 LTS**: `.nvmrc`, `engines`, `NODE_VERSION` de los dos Blueprints, CI.
- **TS 7** en las cuatro partes; `packages/shared` y `packages/cardano` pasan a ESM si TS 7 o Vite+
  lo piden. `exactOptionalPropertyTypes` en una fase aparte: es mucho diff.
- **Vite+** reemplaza Biome (Oxlint + Oxfmt), los CLIs de Vite y Vitest, y `scripts/precommit.sh`.
  Los ~270 archivos de test pasan de `vitest` a `vite-plus/test` con un codemod.
- CI con `setup-vp`.

**Gate:** mismos tests, coverage 100 en las cuatro partes, e2e completo, CI no más lento que los
~2:40 de hoy, y los dos servicios de cada red `live` con el commit. Se reproducen `buildCommand` y
`startCommand` literales antes del push (regla de `CLAUDE.md`).

### R2 — Los cimientos de Effect y el piloto

Effect entra **dentro de la API actual**, detrás del transporte de hoy: Express y oRPC siguen
sirviendo, y los handlers llaman a `runtime.runPromise(...)`.

- **Servicios con su Layer de producción y su Layer de test:** `Config` (reemplaza
  `platform/config.ts`; `render-config.test.ts` sigue), `Db` (Kysely envuelto, errores tipados),
  `Storage`, `Anchor` (envuelve el `AnchorPort` sin tocar `packages/cardano`), `Clock`,
  `CurrentUser`, `Audit`, `Notify`.
- **`ERROR_CODES` → errores con tag** de Schema, mapeados a los mismos status y las mismas claves de
  traducción.
- **`enLote`, `transicionar`, `anclarConReclamo`, `siguienteIndice`** se vuelven operaciones del
  servicio `Db`, con la misma semántica (un `batch`, `changes() = 1`). R7 les cambia la
  implementación, no la firma.
- **`kysely-codegen` contra SQLite** reemplaza `db/types.ts` escrito a mano y
  `esquema-contra-tipos.test.ts`.
- **El piloto:** los cuatro módulos que ya tienen la forma nueva (`dossier`, `disputas`, `encuestas`,
  `metricas`) pasan sus `casos.ts` de `Result` a `Effect.gen`.

**Gate y regla de salida**, como la de `SPEC-615`: arnés intacto, y el dueño mira tres números (líneas
del piloto antes y después, tiempo de la suite, arranque en frío de la API). **Si no le convence, el
plan se frena acá** y la app queda con Effect solo adentro, sin deuda: Express y oRPC siguen.

**E2, medido (2026-12-04).** `dossier` es el piloto: sus casos son efectos sobre `Db` y `Audit` que
fallan con `ERRORES`, y el router los corre con `correr` (`platform/servicios/correr.ts`), el puente
con un solo `ManagedRuntime`. Arnés intacto: la suite entera verde con coverage 100, con sus tests
sin tocar salvo los tres que llamaban al caso directo (ahora le dan la capa), y cuatro tests nuevos
(el puente y el canal del audit a través de la fibra). Medido en una máquina compartida con carga de
30 a 212, así que **base y nuevo se corrieron intercalados** y se reporta también el tiempo de CPU,
que la contención casi no mueve:

| Número | Antes | Después | Qué dice |
|---|---|---|---|
| **Líneas del piloto** | `casos.ts` 356 · `router.ts` 77 | `casos.ts` 384 · `router.ts` 76, más `correr.ts` 35 (una vez para todos los módulos) | **+28 en el caso (+8 %)**. No baja: crecen las firmas, que ahora declaran el error y los servicios (`Effect.fn.Return<A, E, R>`), y cada caso que escribe pide `Db` y `Audit` en dos líneas. Lo que se gana no son líneas: el error de cada caso está en su tipo y la base, el audit y la hora se cambian en un test sin `vi.mock` |
| **Tiempo de la suite** (API, 1243 tests) | pared 208 y 269 s · CPU 716 y 630 s | pared 206 y 309 s · CPU 730 y 797 s | **Sin diferencia medible bajo este ruido.** Lo que agrega es cargar `effect` en los 93 archivos de test que cargan la app: ~0,6 s de CPU cada uno, ~+55 s de CPU (~+8 %), unos +5 s de pared con 12 workers. El número limpio es el job `Tests + coverage (api)` de CI: 2:03 a 3:02 en las cinco corridas antes de E2, y 3:02 en la de E2 (`c7da4ff`). Una corrida no lo separa del ruido de CI: se vuelve a mirar con E1b |
| **Arranque en frío** (`startCommand` literal hasta `API listening`, 15 intercalados) | CPU mediana 4,94 s (mín 4,30) | CPU mediana 5,37 s (mín 4,64) | **+0,35 a +0,43 s de CPU.** Es cargar `effect`, que antes nadie importaba al arrancar: por el barril (`from "effect"`, como está escrito) cuesta ~0,5 s de pared en un proceso nuevo; **por submódulos (`effect/Effect`, `effect/Layer`…), ~0,32 s**. La pared local va de 3,3 a 21 s por la carga y no sirve |

Dos cosas más para el gate: los rojos sueltos que aparecieron con la carga sobre 100 salieron en las
dos versiones (en la base, dos `404` en `auth` y `dossier`; en la nueva, timeouts de 5 s en los tests
de OTel), ninguno reproducible. Los 58 tests de `dossier` con la versión nueva dieron un rojo en 10
corridas, el primero, sin la salida guardada para saber cuál; las 9 siguientes y las 3 de la suite
entera, verdes. Y
`CurrentUser` no entró al piloto: el usuario sigue llegando como argumento, porque armar la `Sesion`
desde `context.usuario` perdería el `agente`; entra con el middleware de seguridad de E3.

### R3 — El contrato, módulo por módulo

Reemplaza A4 y A5. Por cada módulo, en el orden de `SPEC-616` (primero los que las máquinas de
estado no tocan):

1. su contrato en `packages/shared` como grupo de **HttpApi con Effect Schema** (mismo path, mismo
   método, mismos códigos), con la regla de autorización como anotación del endpoint (lo que hoy es
   `meta.guard`);
2. sus casos de uso en Effect; los handlers del grupo, una línea cada uno;
3. el grupo **montado dentro de Express** como handler web, que atiende lo suyo y deja seguir lo
   demás (lo mismo que hace hoy el router oRPC raíz);
4. en la web, sus métodos de `port.ts` pasan al cliente nuevo; los 324 `spyOn` siguen;
5. se borra la ruta Express y, cuando no queda ninguno, oRPC y Zod.

`auth` queda para R5. Los uploads, como excepción con nombre, según lo que haya medido R0.

**Gate:** ningún archivo importa `zod`, `@orpc/*` ni `express` salvo la carcasa; la `MATRIZ` intacta;
`docs:openapi` y `docs:api` regenerados desde HttpApi; la regla 6 de `CLAUDE.md` reescrita
("todo body se valida con Effect Schema").

### R4 — La API sin Express

- El servidor HTTP de Effect (`@effect/platform-node`) sirve el HttpApi y `/health`. **Express,
  helmet, Multer, `express-rate-limit` y supertest se van**: los headers de helmet pasan a un
  middleware de Effect, y el helper de los tests de HTTP manda `Request` al handler web del HttpApi,
  sin cambiar los cuerpos de los tests.
- **Observabilidad:** `@effect/opentelemetry` hacia Grafana reemplaza `sdk-node`,
  `auto-instrumentations` e `import-in-the-middle`; Sentry sigue con su SDK de Node. Sin perder la
  traza que continúa la de la web por `traceparent`, ni los spans de las llamadas a Blockfrost.
- **El rewrite**, si R0 lo confirmó: `render.yaml` y `render.mainnet.yaml` suman a cada static site
  la regla `/api/*` → el servicio de la API de su red; la web llama a su propio origen y CORS (con su
  trampa) se va. Si R0 no lo confirmó, todo sigue cruzando orígenes con CORS, como hoy.
- **La web no cambia de forma**: sigue siendo un static site, que no se duerme. La PWA de `SPEC-222`
  no depende de esta fase y se mergea cuando el dueño lo decida.
- **El entorno pasa al `Config` de Effect** (dueño, 2026-12-03): con Express afuera, todo lo que lo
  lee corre adentro de Effect, y `esquemaDelEntorno` se muda de una vez, con `render-config.test.ts`
  leyendo la definición nueva y `entorno()` borrada. Antes no: Express, la migración y los seeds no
  pueden leer el de Effect, y convivir con dos definiciones es lo que cerró A0.2 (`SPEC-612`). Hasta
  entonces, el servicio `Entorno` envuelve `entorno()`.
- **Deploy:** mismos servicios, mismas URLs, mismo `healthCheckPath`; cambian `buildCommand` y
  `startCommand` (las migraciones siguen antes del servidor). Producción con backup verificado antes
  (`stack.md` §8b). `apps/api/CLAUDE.md` se reescribe: la mitad de sus trampas (Express, oRPC, OTel
  por loader) desaparecen con el código.

**Gate:** e2e completo, los dos ambientes `live`, una evidencia anclada de punta a punta en Preprod y
la URL de la API respondiendo los mismos `curl` de antes.

### R5 — Better Auth

- Tablas de Better Auth en una migración aditiva; las credenciales existentes (`User.passwordHash`)
  se copian a su tabla de cuentas, **sin rehashear** (bcrypt cost 10 como `hash`/`verify`).
- **Roles:** plugin `admin` con `createAccessControl` para los cinco (`admin`,
  `developer`, `buyer`, `verifier`, `notary`), con `set-phone` solo para los que corresponda (parche del
  2026-11-03). **La membresía por proyecto sigue en Effect**: lo que hoy es `authorize({ roles,
  acceso })` pasa a ser rol (Better Auth) + política (servicio `CurrentUser`). El bypass del admin
  sigue en un solo lugar (D-095).
- Rate limit del login (D-045) con el de Better Auth y `trustedProxyHeaders` acorde a
  `TRUST_PROXY_HOPS=1`. El `isActive` revalidado por request pasa a ser revocación de sesión.
- **La sesión de la web**, según R0: con el rewrite, deja `sessionStorage` y el header
  `Authorization` y pasa a una cookie de primera parte; sin el rewrite, sigue por header con el plugin
  `bearer`.
- **`POST /auth/login` y los demás paths de auth de M2-D5 se quedan** como endpoints del HttpApi que
  delegan en Better Auth (que se monta con su `basePath` aparte). Los clientes que no son navegador
  usan siempre la sesión por header (plugin `bearer`): `reconcile.yml` entra así contra mainnet todos
  los días, y lo mismo haría el MCP de `SPEC-701`.
- `JWT_SECRET` se reemplaza por el secreto de Better Auth en los dos Blueprints.

**Gate:** las cinco cuentas de cada red entran con sus passwords de siempre, la `MATRIZ` intacta, y
D-042 reescrita (y `SPEC-606`, si la sesión pasó a cookie).

### R6 — La web por dentro (en paralelo con R2–R5)

Es trabajo 🟢 y no depende de la API: lo puede llevar la segunda persona en la web, como en `SPEC-611`.

- **shadcn con base React Aria.** Radix está en un solo archivo: el costo no es la base sino revisar
  los 60 componentes de dominio contra M2-D3 (`onPress`, `data-*` en vez de `data-state`). Si falta un
  componente en la base `aria`, wrapper propio en `components/ui`; nunca Radix ni Base UI. Los tokens
  de M2-D3 no se tocan (regla 5 del loop).
- **TanStack Form** en los 7 formularios, validando con el mismo Effect Schema del contrato (después
  de R3; antes, con Zod vía Standard Schema).
- **Paraglide** reemplaza el diccionario (1.592 líneas en los dos idiomas, 52 archivos que lo usan).
  Las claves que manda el backend (regla 15) se resuelven con un mapa tipado `ErrorCode → mensaje`:
  una clave sin mensaje deja de compilar. Se conserva que en-US baja solo si es el idioma guardado.
- **Oxlint `jsx-a11y`** con los componentes propios mapeados; axe sigue como hoy (`SPEC-112`).

**Gate:** e2e y coverage 100 en cada pantalla migrada; ningún string nuevo fuera de Paraglide.

### R7 — Postgres (con su propia aprobación)

- Hosting según R0, en la región de Render (`SPEC-603` mostró lo que cuesta cada viaje a la base).
- **Una migración inicial de Postgres** que describe el esquema de hoy; las 16 de SQLite quedan
  archivadas. Las triggers de M8 pasan a `CHECK` y a `EXCLUDE` donde corresponda.
- `enLote` + `changes() = 1` → `UPDATE … RETURNING` en una CTE o transacción con `FOR UPDATE`; se
  van el `LibsqlDialect` propio, el `SqliteTypeCoercionPlugin` y `SPEC-618`. Las fechas, a
  `timestamptz`; los montos siguen `bigint`.
- **Los datos se copian con un script idempotente**, conservando cada id (`stage_ref` on-chain,
  D-058), cada hash y cada `OnChainEvent`. Primero Preprod; después mainnet, con backup verificado de
  Turso, comparación fila por fila y `verify` de cada TXID del piloto antes de apagar la base vieja.
  **La base vieja no se borra en la misma sesión** (regla de producción de `CLAUDE.md`).
- Los tests de integración corren contra Postgres en Docker, como `test:s3` y `test:yaci`, y en CI.

**Gate:** los TXID del piloto verifican igual que antes, y D-038 y D-063 reescritas.

## 6 · Riesgos

| Riesgo | Mitigación |
|---|---|
| **El rewrite de Render no pasa lo que hace falta** (métodos, cookies, 200 MB o el minuto de arranque en frío de la API) | Se mide en R0, antes de comprometer nada. Sin él, la sesión va por header (plugin `bearer`), CORS se queda y la subida va directa a R2 con URL firmada |
| **La API se sigue durmiendo** (Render free, D-040) | Igual que hoy: la web aparece al instante y la espera cae en el primer pedido a la API. Keep-warm sigue prohibido |
| Effect 4 y HttpApi son más nuevos que lo que saben los agentes | `AGENTS.md`/`CLAUDE.md` con la tabla de "lo que escriben mal" de la guía, `@effect/tsgo` en el build y `llms.txt` de Effect |
| `effect/http-api` puede cambiar entre menores (en 4.1.7 ya no es `unstable/`, pero sus módulos siguen marcados `@stability unstable`) | Versión exacta en el catalog para `effect` y todos los `@effect/*` |
| Doble trabajo con A4 si no se frena | Decisión 1 de §1 |
| Un corte en mainnet con el piloto en curso | Cada fase sale primero a Preprod; mainnet recién con el gate de Preprod cumplido y backup verificado |

## 7 · Lo que hay que reescribir en los documentos

Cada fase lo lleva en su commit, no en un `docs(...)` posterior:

- **`DECISIONS.md`:** D-065 **se mantiene** (la web estática, ahora también por decisión del dueño
  del 2026-12-01). Decisiones nuevas que superan D-066 y D-102 (HttpApi y Effect Schema en vez de oRPC y Zod), D-035, D-054
  (Express se va), D-024 (base React Aria), D-025 (Paraglide), D-038 y D-063 (si R7). D-046 se
  mantiene con otra mecánica.
- **`CLAUDE.md` raíz:** reglas duras 4, 6 y 10 (la validación por bytes reales sigue, cambia dónde),
  §Stack, §Comandos (`vp …`), la trampa de `pnpm.overrides` (se va con pnpm 11) y la de CORS (si hay
  rewrite).
- **`apps/api/CLAUDE.md`** se reescribe con la forma de Effect en R4.
- **`specs/stack.md`**, que además hoy está atrasado (dice CommonJS en la API, D-102 lo cambió).
- `SPEC-611`, `SPEC-616` y `SPEC-617` pasan a suspendidas con un puntero a este plan.

## 8 · Tamaño

Sin calendario: el ritmo depende de quiénes trabajen y de lo que mida R0. Para dimensionar:

| Fase | Lo que mueve |
|---|---|
| R1 | configuración + un codemod sobre ~270 archivos de test |
| R2 | ~8 servicios + 4 módulos |
| R3 | 7 módulos, 19 routers Express, Zod en 45 archivos, oRPC en 14 |
| R4 | la carcasa de Express, el helper de 82 archivos de test, observabilidad, el rewrite en dos Blueprints |
| R5 | auth, sesión de la web, dos bases con cinco cuentas cada una |
| R6 | 60 componentes, 7 formularios, 52 archivos con textos |
| R7 | 873 líneas de SQL, 10 usos de `changes()`, dos bases vivas |

La regla de salida de R2 es el punto donde el dueño decide si sigue: lo de antes no deja deuda y lo
de después ya no se para a mitad de un módulo.
