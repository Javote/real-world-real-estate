# SPEC-802 — E3: el HttpApi delante de Express

> E3 del [`PLAN-2026-12-02`](PLAN-2026-12-02-la-semana-de-los-tres-frentes.md) §3 (carril E), la
> primera mitad de R3 de [`PLAN-2026-12-01-stack-nuevo`](PLAN-2026-12-01-stack-nuevo.md). Sobre el
> anexo de [`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md) (el HttpApi montado en Express). **El
> gate: un endpoint real servido por HttpApi con la `MATRIZ` intacta.** El estado vive en
> [`README.md`](README.md).

## Qué se hizo

**`GET /api/v1/notary/dossiers/:id` lo sirve el HttpApi de Effect**, y dejó de existir en el contrato
de oRPC. Es una lectura del notario (`soloRol`, clase `lectura`) cuyo caso ya era Effect desde E2:
el handler es una línea, `dossier.leerPorId(params.id)`.

| Pieza | Dónde | Qué |
|---|---|---|
| El contrato | `packages/shared/src/http-api/` | `Api` (prefijo `/api/v1`), el grupo `DossierApi`, los esquemas (`Cuid`, `Sha256Hex`, `Txid`, `Fecha`, `Dossier`), los errores y la seguridad. **Una subruta propia** (`@plataforma/shared/http-api`): el índice de `shared` sigue sin `effect` (dueño, 2026-12-03) |
| `ERRORES` | `packages/shared/src/http-api/errores.ts` | se mudó de la API: los grupos los declaran como errores de sus endpoints. `apps/api/src/platform/servicios/errores.ts` los reexporta |
| El montaje | `apps/api/src/platform/http-api.ts` + `app.ts` | `NodeHttpServer.makeHandler` sobre `HttpRouter.toHttpEffect(ApiLive)`, con los servicios de `capaDeProduccion` construidos una vez. Un `FindMyWay` con los paths del `Api` decide si el pedido es suyo; si no, `next()` |
| La seguridad | `Autorizacion` (shared) + `AutorizacionLive` (api) | middleware `bearerAuth` que corre `guardar`: la sesión, el alcance del token de agente contra la clase de la ruta, y `autorizar` con la regla de D-088 leída de la anotación `ReglaDeAcceso`. Provee `CurrentUser` |
| El inventario | `lib/route-inventory.ts` | `rutasConGuards`, `matrizViva`, `clasesDeAgenteDeclaradas` y `rutasParaAgente` leen también `rutasDelHttpApi()`; una ruta en el HttpApi y en otro router es un error |
| El OpenAPI | `platform/openapi.ts` | `OpenApi.fromApi(Api)` se suma a `paths`, y sus errores entran como `components.schemas` |
| La web | `apps/web/src/api/port.ts` | `getDossier` por `request` (el `fetch` fino de D2), tipado con `EnElCable<typeof Esquemas.Dossier>`: un `import type`, nada de `effect` en el bundle |

## Lo que se sostiene igual

- **La `MATRIZ` de `route-guards.test.ts` no cambió ni un carácter**: la ruta sigue ahí con
  `auth + autoriza(rol(admin|notary) · soloRol)`.
- **Los cuerpos de error son los de oRPC, literales** (medidos antes de mudar la ruta; los fija
  `apps/api/test/http-api.test.ts`):

  | Caso | Status | Cuerpo |
  |---|---|---|
  | sin sesión / token inválido | 401 | `{ defined: false, code: "UNAUTHORIZED", status: 401, message: "Missing or invalid token" \| "Invalid token" }` |
  | rol que no es notary | 403 | `{ defined: false, code: "FORBIDDEN", status: 403, message: "Forbidden" }` |
  | id mal formado | 400 | `{ defined: false, code: "BAD_REQUEST", status: 400, message: "Input validation failed", data: { issues } }` |
  | dossier que no existe | 404 | `{ defined: true, code: "NOT_FOUND", status: 404, message: "Dossier not found" }` |

- **El orden: 401 antes que 403, y 403 antes que 400.** El middleware corre antes del decode de los
  params: un investor con un id mal formado recibe 403.
- **El catálogo de tools del MCP** (`catalogo-de-tools.test.ts`, literal) no cambió: la tool sale del
  OpenAPI y del inventario, que ahora la leen del HttpApi.
- **La colección de Postman** es idéntica a la de antes.
- **El canal del audit** cruza: el montaje corre el handler adentro de `conAgente`, como
  `authenticate` y `guardOrpc`.

## Lo que cambia, a propósito

- **`data.issues` del 400 tiene otra forma**: `{ path, message }` por issue, sin los campos propios de
  Zod (`origin`, `code`, `format`, `pattern`). El `message` es el mismo (`"No tiene forma de id
  válido"`). La web no los lee; un cliente externo que los leyera ve solo `path` y `message`.
- **El OpenAPI de la ruta**, comparado una vez contra el de oRPC por semántica (`PLAN-2026-12-01` §4):
  mismo path, mismo método, el mismo parámetro `id` con el mismo `pattern`, el mismo esquema del 200
  (con `date-time` en las fechas y los `pattern` de hash y TXID). Cambian el `operationId`
  (`dossier.notary.porId` → `dossier.porId`), suma `tags` y `security` explícitos, y **documenta los
  cuatro errores** (401, 403, 400 y los dos 404, el del guard y el del contrato) como componentes, que
  oRPC no declaraba. Pierde `x-native-type: date`, una extensión de oRPC. Ninguna otra ruta del
  documento cambió. Desde acá, `openapi-freshness` vuelve a ser byte a byte contra sí mismo.

## Cómo funciona, y sus bordes

- **El HttpApi va después del router oRPC y antes de las rutas de Express.** Después de oRPC porque
  un path estático de oRPC (`/notary/dossiers/pending`, hasta que E4 lo mudó) tiene que ganarle al `/:id` del HttpApi; antes
  de Express porque lo que no es suyo sigue de largo.
- **Va después de `express.json()`**: el body ya se consumió, así que **hoy solo sirve endpoints sin
  cuerpo**. El primero con cuerpo (E4) mueve el montaje antes del parser, y `FindMyWay` tiene que
  conocer los estáticos de oRPC para no robarles el pedido.
- **La sesión se resuelve en el montaje, no en el middleware**: `sesionDesde` corre antes de entrar a
  Effect para correr el handler con el canal del audit a la vista (`conAgente`); el middleware la lee
  de un `AsyncLocalStorage`. Sin Express (R4), el canal pasa a ser un servicio y esto se va.
- **Una regla que lee su param del body es un 500** (`Route misconfiguration`): el guard corre antes
  del decode del payload y no tiene qué leer. En Express y oRPC esas reglas existen; en el HttpApi,
  cuando llegue la primera, el guard tendrá que correr después del decode.
- **Un endpoint sin sesión** (`sinSesion`) detrás de `Autorizacion` es un defecto. El primero que se
  mude (el link público, E4) lleva su propio grupo sin ese middleware.
- **El `HttpApiSchemaError` del decode no está en el tipo del handler**, y el middleware de seguridad
  lo recibe envuelto en el `HandlerError` privado del builder (`{ error }`). Sin desenvolverlo, el 400
  sale con el cuerpo vacío.
- **`isPattern` solo lleva el `pattern` al OpenAPI si la regex tiene la flag `u`**; sin ella, el
  esquema sale sin patrón y en silencio.
- **El contrato en Effect compila aparte y sin `.d.ts`** (`packages/shared/tsconfig.http-api.json`):
  tsc no sabe nombrar en una declaración el `unique symbol` que `effect` pone en sus clases (TS4023).
  Los consumidores leen los tipos del fuente; el runtime de la API, el `dist/http-api/`. **Un script
  con `tsx` resuelve el `dist`**: después de tocar `src/http-api/`, `pnpm --filter @plataforma/shared
  build` antes de `docs:openapi`, o el documento sale con el contrato viejo.

## Lo que queda para después

- **`maxFileSize`** entra con el primer endpoint del HttpApi que reciba un archivo (`evidence`, E5),
  como `Storage`: hoy el HttpApi no recibe cuerpos, y configurarlo sería infraestructura para un
  problema que no existe.
- **`CurrentUser` de E1a se borró**: no lo usaba ningún caso, y el que vale es el que provee el
  middleware (`@plataforma/shared/http-api`). Los casos de E1b siguen recibiendo el usuario como
  argumento; el handler se lo pasa cuando un caso lo necesite.
- **E4**: los demás endpoints de `dossier` y los módulos sin estado, sobre este montaje.
