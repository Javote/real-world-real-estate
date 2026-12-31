# SPEC-803 — E4: los módulos sin estado, al HttpApi

> E4 del [`PLAN-2026-12-02`](PLAN-2026-12-02-la-semana-de-los-tres-frentes.md) §3 (carril E), la
> segunda mitad de R3 de [`PLAN-2026-12-01-stack-nuevo`](PLAN-2026-12-01-stack-nuevo.md). Sobre el
> montaje de [`SPEC-802`](SPEC-802-e3-el-httpapi-delante-de-express.md). El estado vive en
> [`README.md`](README.md).

## Qué pide

`dossier`, `disputas`, `encuestas`, `metricas`, `notificaciones` y `audit`, cada uno: su grupo de
HttpApi en `shared` (por la subruta, no por el índice), handlers de una línea, la ruta oRPC/Express
borrada en el mismo commit y sus métodos de `port.ts` por el cliente fino. **El gate, por módulo:** el
e2e de sus test IDs y coverage 100. El plan lo pensaba en paralelo, un agente por módulo; acá va en
serie, de a un corte por commit (un solo agente, `CLAUDE.md`).

## Cómo se corta

Por lo que el montaje de E3 ya sabe servir, no por módulo entero:

1. **Las lecturas sin cuerpo**, que andan sobre el montaje de hoy (después de `express.json()`).
2. **Las mutaciones con cuerpo**, que piden mover el montaje antes del parser y que `FindMyWay` no le
   robe a oRPC un path estático.
3. **Lo que no es JSON** (el PDF del dossier) y **lo que va sin sesión** (el link público, con su
   limitador por path y un grupo sin `Autorizacion`).

## Hecho

### `dossier`, las lecturas (2026-12-04)

| Endpoint | Regla | Nota |
|---|---|---|
| `GET /notary/kpis` | `soloRol` + `scopeEnQuery` | "lo suyo" sale de `CurrentUser`: el admin ve todo |
| `GET /notary/dossiers/pending` | `soloRol` | estático: dentro del HttpApi le gana a `/:id` sin depender del orden del montaje |
| `GET /notary/dossiers/:id` | `soloRol` | E3 |
| `GET /notary/signatures` | `scopeEnQuery` | el primer query: `limit` 1–100, 20 si falta |
| `GET /investor/units/:id/dossier` | `dueño` vía `Unit` | la primera regla con recurso: un `id` que no es suyo es 403 desde el guard |

- **Los cinco 200 son los de oRPC**, comparados por semántica en el OpenAPI (propiedades, `required`,
  `pattern`, `format`), y el `limit` del query también: `integer`, 1 a 100, `default: 20`.
- **Un query viaja en strings, y el OpenAPI de HttpApi describe ese lado**: `limit` salía `string`, y
  el catálogo del MCP arma con eso la entrada de la tool. `queryConSuTipo`
  (`packages/shared/src/http-api/esquemas.ts`, como `OpenApi.Transform` del endpoint) lo reescribe con
  el JSON Schema del lado del tipo. Todo endpoint con un query numérico lo lleva.
- **Un query que no decodifica es el 400 de oRPC**, con el issue en su clave (`path: ["limit"]`).

### `dossier`, las mutaciones (2026-12-04)

| Endpoint | Regla | Nota |
|---|---|---|
| `POST /notary/dossiers/:id/sign` | `soloRol` | 201 la firma nueva, 200 la repetida con el hash firmado: el 201 se codifica solo, el 200 lo arma el handler (`conStatus`) |
| `POST /notary/dossiers/:id/reject` | `soloRol` | |
| `POST /investor/units/:id/dossier/share` | `dueño` vía `Unit` | sin cuerpo, 201 |

- **El HttpApi va antes que `express.json()`**, que se comería el cuerpo: Effect no toma uno ya
  parseado. Detrás de CORS y, por eso, **antes que oRPC y que Express**. Que un `/:id` suyo no se
  trague un path de otro router lo cuida `rutasConGuards`: arma cada path de los otros con sus
  parámetros llenos y falla si el HttpApi lo atendería (`atiendeElHttpApi`, el mismo router que el
  montaje).
- **Del parser hereda dos cosas:** un `Content-Length` de más de 100 KB es el 413 de Express
  (`{ message: "request entity too large" }`, antes de entrar a Effect), y el cuerpo se lee con
  `MaxBodySize` en el mismo límite. Un JSON roto es 400, **con la forma de oRPC** (`BAD_REQUEST`, el
  issue `Expected a valid JSON body` en `data.issues`), no el `{ message }` de `errorHandler`: el
  status es el mismo y la web no lee ese cuerpo. **Lo que no cubre:** un cuerpo *chunked* (sin
  `Content-Length`) de más del límite corta la lectura como defecto, 500 en vez de 413; y un
  `Content-Type` que no es JSON es 415, donde `express.json()` lo dejaba pasar vacío y oRPC daba 400.
  Ningún cliente nuestro manda ninguno de los dos.
- **Los tres 2xx del OpenAPI son los de oRPC**, comparados por semántica: `signedAt` y `anchor` van
  con `optionalKey` (con `optional` el OpenAPI los dibuja `null`-ables), y el caso tipa su firma con
  `Esquemas.FirmaDelDossier`.
- **Los códigos de error de un endpoint del HttpApi los declara `errorDeclarado`**, y
  `error-codes.test.ts` lee también `shared/src/http-api`.

### `profile`, de BA3 (2026-12-04)

`GET /profile`, `PATCH /profile` y `PATCH /profile/notifications` (`ProfileApi`, la regla
`scopeEnQuery: "User.id = usuario"` para los cinco roles; `lectura`, `libre`, `libre`). Los casos en
`modules/profile/casos.ts`, los handlers en `modules/profile/http-api.ts`, una línea en
`platform/http-api.ts`. El OpenAPI de las tres, comparado por semántica, es el de oRPC; las
preferencias ahora declaran sus cinco campos como `required`, que es como salían siempre.

**Lo que cambia, a propósito, y es el primer módulo que venía de Express y no del contrato:**

- **Los rechazos del guard toman la forma de oRPC** (`{ defined: false, code, status, message }`)
  en vez del `{ message }` de `authenticate`. El `message` es el mismo, y la web lee `message` y
  `code` (`transporte.ts`, `claveDeError.ts`).
- **Una clave de más sigue siendo 400**, como con el `strictObject`, pero por otro camino: el grupo
  anota `HttpApi.PayloadParseOptions` con `onExcessProperty: "error"` (el `Struct` de Effect 4 no
  tiene cómo pedirlo). El issue lleva la clave en su `path`; el de Zod la llevaba en `keys`.
- **El audit de `UPDATE_PROFILE` va en el mismo lote que el cambio**; antes era una escritura aparte.

### `users`, de BA3 (2026-12-04)

Los cinco de `/users` (`UsersApi`, `{ roles: ["admin"], acceso: "soloRol" }`, todos `nunca`). Los
casos en `modules/users/casos.ts`. `Email` y `Password` en `esquemas.ts` repiten la regex y los
mensajes de `z.email()` y `passwordSchema` (el conteo de bytes es el mismo `byteLength`), y
`test/users.test.ts` fija los tres mensajes. El OpenAPI es el de oRPC más el `pattern` del email, y
sin el 400 `RELATED_RESOURCE_NOT_FOUND` del alta, que no podía darse: `User` no tiene foreign keys.

- **El alta va en un lote** (usuario, credencial y audit): un email repetido es el 409 declarado y no
  deja nada. Antes, `CREATE_USER` se escribía aparte.
- **El audit de `UPDATE_USER` y `DELETE_USER` va en el lote del cambio**, con la credencial nueva y la
  revocación de sesiones cuando corresponden.

### `auth`, de BA3 (2026-12-04)

`POST /auth/login` y `GET /auth/me` (`AuthApi`). Con esto BA3 termina: no queda nada de sesión ni de
usuarios en Express.

- **El login es el primer endpoint público del HttpApi.** Lleva el middleware `Publico` en vez de
  `Autorizacion`, y `{ sinSesion: true }`: `PublicoLive` no sirve un endpoint con otra regla, como
  `guardar` no sirve uno público detrás de la sesión. Su 401 (`Invalid credentials`, con la forma
  de oRPC) lo declara `Publico` y no el endpoint: declarado en los dos lados, el generador del
  OpenAPI lo nombraba distinto leyendo `dist` que leyendo el fuente, y `openapi-freshness` quedaba
  rojo.
- **Su limitador va en `app.ts`, delante de `montarHttpApi`** (`app.post("/api/v1/auth/login",
  loginRateLimiter())`): cuenta por IP y no lee el cuerpo. El link público del dossier (E4-dossier)
  se arma igual.
- **`/me` contesta con el 401 de `Autorizacion`** si el usuario se borró entre el guard y la lectura.
- **El 400 lista todos los issues** (`HttpApi.PayloadParseOptions` con `errors: "all"`, en el `Api`),
  como Zod: sin eso, el decode de Effect corta en el primero. Vale para todos los módulos mudados.
- **Fuera de un middleware de seguridad, el `HttpApiSchemaError` llega crudo**, no envuelto en el
  `HandlerError` del builder: `errorDelDecode` acepta las dos formas.
- `CLASE_DE_AGENTE_EN_EXPRESS` pierde las entradas de `auth`, `users` y `profile`: ninguna ruta de
  Express las leía ya.

### El PDF y el link público del dossier, E4-dossier (2026-12-04)

`GET /investor/units/:id/dossier/export.pdf` y `GET /public/dossier/:shareToken`. Con esto el
dossier entero lo sirve el HttpApi: el contrato de oRPC ya no tiene `dossier`, y `contract.min.json`
lo perdió.

- **El PDF es `asUint8Array` con `application/pdf`**, y el handler arma la respuesta con su
  `content-disposition`. El OpenAPI ahora declara el binario; el de oRPC no declaraba contenido.
  Por eso `esDeArchivos` (el catálogo del MCP) toma como descarga todo éxito que no sea JSON, no
  solo el que no declara contenido: si no, el PDF entraba como tool.
- **El link público va después de `.middleware(Autorizacion)`**, que alcanza solo a los endpoints
  agregados antes, con `Publico` y `{ sinSesion: true }`. Su limitador por path pasó en `app.ts`
  delante de `montarHttpApi`. Su OpenAPI declara un 401 que nunca da: lo trae `Publico`, por el
  login.
- **La web lo pide con `request()`** y no con el cliente del contrato; `port.dossier.test.ts` se
  fue, y el caso está en `port.contract.test.ts`.

### `encuestas` (2026-12-29)

`POST /investor/surveys/:token/respond` (`Publico`, `{ sinSesion: true }`) y `GET /admin/nps` (`soloRol`
del admin). Los handlers en `modules/encuestas/http-api.ts`; los casos no cambiaron.

- **Su limitador pasó en `app.ts` delante de `montarHttpApi`**, como el del login y el del link público:
  detrás no contaría ningún pedido.
- **El comentario se mide después de recortarle los espacios**, como hacía Zod. El OpenAPI describe lo que
  viaja, así que ya no declara el máximo de 1000; el 400 es el mismo.
- **Una clave de más sigue siendo 400**, con `PayloadParseOptions` en el grupo.
- **Una ruta que se muda se suma a dos listas escritas a mano:** `packages/shared/src/http-api/http-api.test.ts`
  y `apps/api/test/http-api.test.ts`.

### `metricas` (2026-12-29)

`GET /admin/pilot-metrics` y `GET /admin/document-completeness`, los dos `soloRol` del admin. Los casos no
cambiaron; `pilot-metrics.ts` y el resumen del NPS salieron de Zod.

- **Un query que era `strictObject` anota `HttpApi.QueryParseOptions`** con `onExcessProperty: "error"` en su
  grupo: `PayloadParseOptions` alcanza solo al cuerpo, y sin esto `?projectId=` en el panel se ignoraría y
  devolvería todos los proyectos en vez de un 400.

### `notificaciones` (2026-12-29)

`GET /notifications/unread-count` (`lectura`), `PATCH /notifications/:id/read` (`libre`, 204) y
`GET /investor/notifications` (`lectura`, del admin y del buyer). Los casos no cambiaron.

- **Sus ids siguen llevando marca** (SPEC-616): `idConMarca` (`esquemas.ts`) la pone solo en el tipo.
- La web los pide con `request()`, y `port.contract.test.ts` compara los tres con el OpenAPI.

### `audit` (2026-12-29)

`GET /audit-logs` y `GET /audit-logs/telemetry/reservation-to-escrow`, los dos `soloRol` del admin. Era una
ruta de Express: ahora es `modules/audit/`, con la cuenta de los minutos en `rules.ts`.

- **Los rechazos del guard toman la forma de oRPC**, como en `profile`: el `message` es el mismo.
- El aviso por una duración negativa es uno por pedido, con cuántas se descartaron, y no uno por fila.
- `CLASE_DE_AGENTE_EN_EXPRESS` y `ORPC_MIGRADAS` pierden sus dos entradas.

### `disputas`, y el final del contrato de oRPC (2026-12-29)

`POST /disputes` (`nunca`), `GET /disputes` (`lectura`) y `POST /disputes/:id/resolve` (`nunca`). Los casos no
cambiaron.

- **Una regla puede leer el cuerpo o el query** (`en: "body"`, `en: "query"`): abrir una disputa se autoriza por el
  `stageId` que viaja en el cuerpo. `guardar` lee el cuerpo solo si la regla lo pide y después de la sesión, así que
  el orden sigue siendo 401, 403 y 400. El pedido lo deja guardado y el decode no lo vuelve a leer. Un JSON roto, o
  un param que falta o que no es texto, es 400 `Missing or invalid "x"`.
- La matriz de guards dice de dónde sale: `Stage:stageId@body`, `projectId@query`.
- **Era el último módulo del contrato de oRPC, y con él se fue todo lo que lo servía:** `contract.min.json`, el
  cliente de la web, el router raíz, `procedimiento`, `Contexto` y `guardOrpc`. En `contract/` quedan los tipos de la
  regla (`guard.ts`). oRPC sigue adentro de las rutas de Express hasta E5.

## Lo que falta

E4 está completo; los módulos que quedan en Express son E5. `evidence` ya se mudó entero (`modules/evidence`), con
esto de nuevo:

- **La descarga es un stream**: el handler devuelve `HttpServerResponse.raw(readable)`, y Effect lo manda por
  partes y corta la conexión si el storage falla a mitad (`spec-217-download-streaming.test.ts`).
- **Un 400 con motivo** en el `PATCH` (`EVIDENCE_UNATTRIBUTED`) es `PedidoInvalido` con `codigo`, que viaja en
  `data.code` como antes.
- **La subida declara `asMultipartStream`, no `asMultipart`**: con el payload ya guardado, el servidor recibiría
  2 GB antes de mirar si la etapa está cerrada, y pasarse del tope sería un defecto. Con el stream, el handler mira
  la etapa primero y `recibirArchivos` (`platform/recibir-archivos.ts`) baja cada archivo a disco y corta en el byte
  que se pasa. Los temporales se borran al cerrar el scope, salvo lo guardado.
- **El límite del cuerpo sale del payload**: el montaje usa el `maxTotalSize` que declara el endpoint, y 100 KB si
  no declara ninguno.
- **Rechazar antes de recibir pide drenar** (`drenarElCuerpo`): si no, quien está subiendo ve la conexión cortada
  y no el 409.

Dos respuestas cambiaron, y ninguna la usa la web: un `:fileHash` mal formado de un paquete que no existe es 404 y
no 400 (la regla corre antes del decode), y una subida en JSON es 415 y no 400.

`stage` también (`modules/stage` y `modules/certifier`, 2026-12-29): la etapa, sus dos `PATCH` y las nueve rutas del
certifier. `mover` es la única puerta a `transitionStage`, para el developer y para el certifier.

- **Un id del path sin forma de id es 400 en el guard** (`tieneFormaDeId`), para todos los módulos: la regla lo busca
  antes del decode, y desde la mudanza de `evidence` salía como un 404 de algo que no existe.
- **`HttpApi.PayloadParseOptions` se puede anotar en un endpoint**, no solo en el grupo: mover una etapa rechaza una
  clave de más y corregirla la ignora, como antes.
- **Los 409 de certificar y observar llevan su código** (`STAGE_TRANSITION_INVALID`, `STAGE_EVIDENCE_REQUIRED`,
  `STAGE_EVIDENCE_UNATTRIBUTED`). Antes eran un `CONFLICT` con el código en el `message`; la web mostraba, y muestra,
  el mismo texto genérico.
- Un cuerpo en `certify`, `accept` o `decline` se ignora: no lo declaran.

`project` va en dos cortes. El primero (`modules/project`, 2026-12-29) son las quince rutas de `/projects`: el alta y
los miembros del admin, los documentos, el edificio, el perfil del developer y la obra. El segundo
(`modules/developer`) son las diez de `/developer` que no son de unidades, invitaciones ni capital, y la portada pública.

- **Una restricción de la base que es un resultado del dominio se nombra con `siChoca`**
  (`platform/servicios/restricciones.ts`): `repetido` es un índice único y `sinReferencia`, una clave foránea. La que
  no se nombra sigue siendo un defecto.
- **`Instante` es el instante que manda el cliente**, y un test lo compara valor por valor con `z.iso.datetime()`.
- El contrato del perfil ya no dice que `organization` puede ser `null`: sin organización siempre fue 404.
- **Una escritura termina aunque el cliente corte** (`enteraSiEscribe`), para todos los módulos: Effect interrumpe el
  handler al cerrarse la conexión, y Express no lo hacía. Lo que se puede cortar es leer el cuerpo. Un endpoint que
  recibe archivos lo lee adentro del handler y marca él qué parte es: `subir` es entera salvo `recibirArchivos`.
- **La idempotencia es un middleware del endpoint** (`Idempotencia`, en `seguridad.ts`), adentro de `Autorizacion`: la
  clave es de cada usuario. Un solo núcleo (`reclamar`, `platform/idempotencia.ts`) sirve a los dos bordes mientras
  queden altas en Express; sus dos 409 ahora salen en el OpenAPI.
- **La cuota agotada es un error con datos** (`CuotaDeAnclajesAgotada`): `errorDeclarado` no los lleva, y el agente
  necesita el tope. El alta audita en su lote.
- **La portada entra por `recibirArchivos` y la API deja Multer.** Pasarse por más de 1 MB del tope es 413 y no 400;
  la web valida el tamaño antes de mandar.
- **Un mínimo de caracteres se escribe con `isMinCodePoints`**: con `isMinLength(3)` el OpenAPI dice 2, porque cuenta
  unidades UTF-16 y JSON Schema, caracteres.
