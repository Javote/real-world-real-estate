# SPEC-701 — El MCP de la app: un usuario autenticado le da órdenes a su agente

> **R0 cerrado el 2026-12-01 (D-107)**; lo que expone una mutación espera M1–M5 de las máquinas de
> estado. Nace el 2026-12-01 de evaluar
> "sumarle un MCP a la app para que sea apta agentes", con el alcance que fijó el dueño: *un usuario
> autenticado le pide a su agente "creá tal proyecto" y el agente lo hace con sus permisos*. Escribe
> todas las objeciones y el plan de refactorización que las mitiga antes de exponer nada. Nivel 🟡
> (auth, migración, cadena); la emisión de tokens se revisa como 🔴. El estado, en
> [`specs/README.md`](README.md).

**No es [`SPEC-020`](SPEC-020-servidores-mcp-del-repo.md).** Aquella conecta MCPs de terceros
(Sentry, Grafana, Render) al agente que *desarrolla* el repo. Esta expone *PropNexus* como servidor
MCP para el agente de *un usuario de la plataforma*.

## Lo que hay hoy (medido contra el código, 2026-12-01)

- **Ningún entregable de `docs/` pide un MCP ni una API para agentes.** Lo más cerca es la
  verificación por terceros (M1-D2 README, plan de backend §12.5, M2-D4 Pattern 3 *"integrator"*),
  que es de lectura. Una superficie para operar en nombre del usuario es nueva.
- **El contrato oRPC cubre 4 módulos** (`dossier`, `disputas`, `encuestas`, `metricas`; ~15
  procedimientos) con el guard como dato en `meta`. **El resto (~83 rutas, 33 que mutan) ya
  delega en un handler oRPC (`delegarAOrpc`) pero el guard vive en el `authorize()` de Express**
  (p. ej. `apps/api/src/routes/developer.routes.ts:206`). A4 ([`SPEC-616`](SPEC-616-el-resto-modulo-por-modulo.md))
  está sin empezar, y `project` es su último módulo.
- **Crear un proyecto ancla 10 eventos en Cardano**: `createProjectProcedure`
  (`developer.routes.ts:123`) inserta el proyecto y las 10 stages de `DEFAULT_STAGE_CATALOG`
  (`packages/shared/src/stage.ts:50`) y después llama a `anchorEvent` una vez por stage, en serie y
  dentro de la request (18,5 s medidos en Preprod). El `writeAuditLog` va fuera del lote.
- **La sesión es una fila de `Session` de Better Auth** (D-109): 7 días, su id firmado viaja en
  `Authorization`, emitida por `POST /auth/login`. No tiene alcance; la cortan `isActive = false`
  (por pedido y revocando sus sesiones) o su vencimiento (`middlewares/auth.ts`, `sesionDesde`).
- **Rate limit solo en tres lugares**: login, link público del dossier y encuestas
  (`middlewares/rateLimit.ts`, `app.ts:103-109`), todos por IP. Ninguna ruta autenticada tiene
  límite por usuario.
- **`AuditLog` no distingue canal**: `actorUserId`, `action`, `entityType`, `entityId`,
  `metadataJson` (`apps/api/src/db/types.ts:129`).
- **Los montos viajan en unidades mínimas**: `priceMinorUnits` entero + `currency`
  (`packages/shared/src/unit.ts:13`). La API no manda mails; las notificaciones son in-app.
- **Las máquinas de estado tienen carreras reproducidas** (H4, H5, H6 de
  [`AUDITORIA-2026-12-01`](AUDITORIA-2026-12-01-maquinas-de-estado.md)), con su plan M1–M9 sin empezar.

## Las objeciones

Severidad: **bloqueante** (no se expone nada hasta resolverla) · **alta** · **media** · **baja**.

### Producto y dominio

| # | Objeción | Severidad |
|---|---|---|
| O1 | **Un agente no atestigua.** De las cuatro afirmaciones de D-026, *"esta persona atestiguó haberlo revisado"* se vacía si certificar, observar, firmar o rechazar un dossier lo hace un agente. La firma del notary y la certificación son el valor del producto | bloqueante |
| O2 | **Aceptar o rechazar una invitación es el consentimiento de una compra.** Que lo decida un agente cambia quién consiente, y H4/H5 muestran que esas dos rutas ya se pisan | bloqueante |
| O3 | **"Creá tal proyecto" no es una acción libre: son 10 anclajes.** En mainnet cada uno paga fee con la wallet del servicio. Un agente en loop, o reintentando con otro `slug`, la vacía sin que ningún guard lo frene | alta |
| O4 | **Los montos en unidades mínimas.** Un agente que lee "USD 120.000" y manda `priceMinorUnits: 120000` publica una unidad a USD 1.200. Es silencioso: Zod lo acepta | alta |
| O5 | **Las fechas.** "Entrega en marzo" no es un timestamp UTC; el agente elige día y zona | media |
| O6 | **No está en `docs/` ni cierra un criterio de Catalyst**, y compite con las máquinas de estado y A4. *"Nada de infraestructura para problemas futuros"*: hace falta un consumidor real | media |
| O7 | **El copy.** La API devuelve claves (regla 15) y la web las traduce. El agente recibe `RESOURCE_ALREADY_EXISTS` sin el texto, y las descripciones de las tools son copy nuevo sin diccionario ni idioma decidido | baja |

### Autorización y sesión

| # | Objeción | Severidad |
|---|---|---|
| O8 | **Llamar a los procedimientos desde adentro saltea la autorización** de las ~83 rutas cuyo guard vive en Express. Un MCP armado así le da al agente más permisos que al usuario | bloqueante |
| O9 | **El JWT no sirve como credencial de agente**: vale 7 días, da toda la cuenta, no se revoca solo, lleva el email y termina pegado en el archivo de configuración de un cliente de terceros | alta |
| O10 | **Los conectores de claude.ai y ChatGPT piden OAuth 2.1** (a confirmar contra su documentación al decidir): servidor de autorización, PKCE, pantalla de consentimiento | alta, si el destino son esos clientes |
| O11 | **El admin todo lo puede** (el bypass vive en `projectScope`/`auditScope`). Un token de admin en un agente es la cuenta más peligrosa en el lugar menos controlado | alta |
| O12 | **El audit no dice si lo hizo una persona o su agente.** Ante una disputa no se puede reconstruir quién decidió | alta |

### Concurrencia e idempotencia

| # | Objeción | Severidad |
|---|---|---|
| O13 | **Los agentes reintentan.** Si el cliente corta a los 15 s y el alta tarda 18,5 s, el reintento con el mismo `slug` da 409, pero con otro crea un segundo proyecto y 10 anclajes más. Unidades e invitaciones no tienen ni eso | alta |
| O14 | **Los agentes llaman en paralelo.** Las carreras H4, H5 y H6, que hoy hacen falta dos humanos para disparar, pasan a ser lo normal | alta |
| O15 | **Render free duerme a los 15 min**: el primer pedido después de la siesta tarda lo que tarda el arranque, el cliente corta y reintenta (O13) | media |

### Seguridad y datos

| # | Objeción | Severidad |
|---|---|---|
| O16 | **Inyección entre usuarios.** El agente de un developer, con tools de escritura, lee textos que escribieron otros: el motivo de una disputa, un perfil, el nombre de un proyecto. Un comprador puede escribir instrucciones ahí | alta |
| O17 | **Ningún límite por usuario en rutas autenticadas.** Un agente en loop agota el free tier de Render y la cuota de Turso para todos. Si el MCP llama a la API por loopback, todo sale de `127.0.0.1` y un límite por IP pone a todos los usuarios en el mismo balde | alta |
| O18 | **Datos personales hacia el proveedor del LLM.** El developer ve nombres y emails de sus compradores; su agente se los manda a un tercero, fuera del país. Es un flujo nuevo que la política de privacidad no contempla | alta |
| O19 | **Mainnet.** Un MCP encendido en `-mainnet` escribe en la cadena real con plata real | alta |
| O20 | **Archivos.** MCP es JSON: un archivo viaja en base64 dentro del body, sin la validación por magic bytes ni los topes de `evidence-rules.ts` del camino Multer. Y el hash lo calcula siempre el servidor (regla 3): nunca se acepta uno que mande el agente | media |
| O21 | **Una dependencia nueva** (`@modelcontextprotocol/server`, P0): audit en CI, compatibilidad con Zod 4, cadena de suministro | media |
| O22 | **`/mcp` y el navegador.** CORS lista métodos a mano en `app.ts`; `/mcp` no tiene que quedar abierto a un origen web, y Streamable HTTP pide validar `Origin` | baja |

### Calidad y proceso

| # | Objeción | Severidad |
|---|---|---|
| O23 | **Una tercera copia del contrato.** Tools escritas a mano divergen de la API igual que divergía la web antes de `SPEC-609` | alta |
| O24 | **Demasiadas tools.** Exponer las ~99 operaciones del OpenAPI degrada al agente; tiene que ver solo las de su rol | media |
| O25 | **La vara del repo.** Coverage 100 sin `v8 ignore`, la ruta en `route-guards.test.ts`, y una superficie sin test IDs de M2-D5 (regla 4): hace falta una convención | media |
| O26 | **Una pantalla para emitir tokens no tiene captura ni componente en M2-D3** (reglas 2 y 3 del loop): no se puede transcribir, habría que diseñarla | media |
| O27 | **El nombre de una tool es un contrato público.** Los usuarios guardan prompts y flujos que la nombran; renombrar rompe sin que CI lo vea | baja |
| O28 | **Observabilidad.** Por loopback cada llamada son dos requests en Tempo; las tools necesitan span con nombre propio | baja |

## El plan de refactorización

**El principio: cada paso sirve aunque el MCP no salga nunca.** Los primeros cinco arreglan cosas que
la web también sufre (doble clic, carreras, abuso, audit); el MCP se monta al final sobre una API que
ya no depende de la buena conducta de su cliente.

### R0 — Las decisiones (sin código)

§Decisiones, más una entrada en `DECISIONS.md` cuando el dueño las tome. **Cierra O6 y define el
alcance de O10, O11, O18 y O19.**

### R1 — Las máquinas de estado, primero

M1–M5 de [`PLAN-2026-12-01`](PLAN-2026-12-01-maquinas-de-estado.md): cada transición como escritura
condicional y un solo escritor por máquina. **Ya está planeado; esta spec solo lo vuelve
prerrequisito.** Cierra O14. Ningún paso de abajo que exponga una mutación sale antes de M5.

### R2 — Cada procedimiento declara qué puede hacer un agente

Una clase por procedimiento, como dato y **fail-closed**:

| Clase | Qué es | Procedimientos (hoy) |
|---|---|---|
| `lectura` | No muta | todos los `GET` |
| `libre` | Muta sin tocar la cadena y se puede deshacer | unidades (`POST /projects/:id/units`, `PATCH /units/:id`), invitar compradores, favoritos, perfil, notificaciones leídas |
| `ancla` | Escribe en Cardano o dispara un anclaje | alta de proyecto, `PATCH /stages/:id/state`, liberaciones, anclaje y reintento de evidencia, alta de evidencia |
| `nunca` | Atestigua, consiente o destruye (O1, O2) | certificar y observar, firmar y rechazar dossier, aceptar y rechazar invitación, todo `DELETE`, todo lo exclusivo de admin |

- En los módulos del contrato, la clase va en `meta.agente` junto al `guard`. En las rutas que todavía
  no migraron, en un literal por método y path, como el de `test/route-guards.test.ts`. A4 la mueve a
  `meta` con cada módulo.
- **Un test fija que toda ruta que muta tiene clase**, y que una ruta sin clase es `nunca`. Sumar una
  ruta obliga a decidir su clase, igual que sus guards.
- Cierra O1, O2, O11 (todo lo de admin es `nunca`) y prepara O23 y O24. 🟢.

### R3 — Idempotencia en las altas

Header `Idempotency-Key` en las altas (`POST /developer/projects`, unidades, invitaciones): tabla
`IdempotencyKey (userId, key, ruta, statusCode, respuesta, createdAt)`, con índice único
`(userId, key)`. La segunda request con la misma clave devuelve la respuesta de la primera; una que
llega mientras la primera corre da 409. Es **un reclamo, no una lectura previa**: un `INSERT` que gana
uno solo (`CLAUDE.md` de la API, *"Ninguna escritura usa `db.transaction()`…"*). La web la manda
también y deja de crear dos proyectos con un doble clic. Cierra O13 y la mitad de O15. 🟡
(migración).

> **Hecho el 2026-12-02 (P1)**, con la `0018_idempotency_key.sql` y el middleware `idempotente`
> (`apps/api/src/platform/idempotencia.ts`) entre `authorize` y el handler de las tres altas. Lo que
> agrega a lo de arriba:
>
> - **La clave promete ruta y body**: la fila guarda también `huella`, el SHA-256 del body. La misma
>   clave con otra ruta u otro body es 409 `IDEMPOTENCY_KEY_REUSED`, no la respuesta de otra alta
>   (un agente que reusa la clave entre dos unidades creería haber creado las dos).
> - **Solo se guarda un 2xx**, antes de mandarlo (así el reintento que llega apenas lo recibe ya lo
>   encuentra). Un error borra la fila y el reintento corrige y corre de nuevo. La repetición sale
>   con `Idempotent-Replayed: true`.
> - **Un reclamo sin respuesta de más de 5 min** (`RECLAMO_DE_IDEMPOTENCIA_MS`: el proceso se
>   reinició a mitad) se retoma, solo con la misma ruta y el mismo body.
> - **Sin header, el alta corre como siempre**: la clave es opcional. Una clave fuera de
>   `^[A-Za-z0-9._:-]{1,128}$` es 400.
> - **El OpenAPI la declara** como parámetro `in: header` de las rutas que llevan `idempotente`
>   (`leerMontaje().idempotentes`), y `idempotencia.test.ts` fija esas tres como literal.
> - **La web** manda una clave por intento (`useClaveDeIdempotencia`): el mismo body reusa la clave
>   y un alta que salió bien la renueva.
> - Las filas no se borran: son pocas (una por alta con clave). Si pesan, un `DELETE` de las de más de
>   un día alcanza.

### R4 — Límites por usuario

- Un limitador por `userId` (no por IP) en toda ruta autenticada que muta.
- **Una cuota de anclajes por usuario y por día**, contada en `OnChainEvent` del usuario, que
  devuelve 429 con su código en `ERROR_CODES`. Un alta de proyecto consume 10.
- Las variables (`USER_RATE_LIMIT_MAX`, `ANCHOR_DAILY_QUOTA`) van al schema de `platform/config.ts` y
  a los dos Blueprints (D-076).

Cierra O3 y O17. Le sirve a la web igual: hoy nada frena a una sesión robada. 🟡.

> **Hecho el 2026-12-01, la cuota en el alta de proyecto** (`platform/cuota-de-anclajes.ts`,
> `test/cuota-de-anclajes.test.ts`). Cuenta los `OnChainEvent` de las últimas 24 h en los proyectos
> donde el usuario es developer, sin migración. Es la condición del `INSERT` del proyecto, primera
> sentencia de su lote, y los 10 `STAGE_CREATED` entran en ese mismo lote (antes se insertaban
> después, uno por uno): tres altas en paralelo con lugar para una dejan una. Pasado el tope, 429
> `ANCHOR_QUOTA_EXCEEDED` con `{ quota }` y nada escrito. `ANCHOR_DAILY_QUOTA` = 50 en los dos
> Blueprints. **Las otras `ancla` la suman cuando se expongan** (R8: no entran en v1), y **el
> limitador por usuario va con `/mcp` sobre el HttpApi** (R7), donde vive el transporte.

### R5 — Tokens de agente y el canal en el audit

> **B0 (2026-12-02, [`SPEC-801`](SPEC-801-b0-el-spike-de-better-auth.md)):** D5 = `apiKey`. La
> tabla `AgentToken` de abajo no se hace: es `ApiKey` de `@better-auth/api-key`, que la cubre campo
> por campo (`key` SHA-256, `prefix`, `permissions` por alcance, `expiresAt`, `enabled` para revocar,
> `lastRequest`), y va en la migración de B2. Lo que cambia: una clave vencida se **borra**, así que el
> audit lleva también su `name`.

Una sola migración (tiene que esperar el backup de las dos bases, como M8):

- **`AgentToken`**: `id`, `userId`, `nombre`, `tokenHash` (SHA-256 del token; el token se muestra una
  vez y nunca se guarda en claro), `alcance` (`lectura` | `escritura`), `expiresAt` (90 días como
  máximo), `revokedAt`, `lastUsedAt`, `createdAt`. El token tiene prefijo propio (`pnx_…`) para que
  `sesionDesde` lo distinga del JWT sin tocar el camino de la web. Sin email adentro: es opaco.
- **`AuditLog.canal`** (`web` | `agente`) y el `tokenId` en `metadataJson`, puestos por el contexto
  de la request, no por cada handler.
- **La emisión no tiene pantalla en v1** (O26): un comando, `pnpm --filter @plataforma/api
  agente:token <email> <nombre> <alcance>`, que corre el dueño y entrega el token a mano. Una pantalla
  de perfil para emitir y revocar es una decisión de diseño aparte.
- Revocar es `revokedAt`; desactivar al usuario sigue cortando todo.

Cierra O9 y O12. 🟡, con la generación y la comparación del token revisadas como 🔴. **Si R0 decide
claude.ai o ChatGPT como destino, R5 se reemplaza por OAuth 2.1 en una spec propia** (O10): los tokens
de R5 siguen sirviendo para Claude Code y Cursor.

> **Escrito el 2026-12-02 (P4), sobre la rama de B2: entra a `main` detrás de ella.** El plugin
> `apiKey` en `platform/better-auth.ts` (`pnx_`, `requireName`, 90 días como techo, sin su rate limit
> de 10 por día y sin `deferUpdates`: cada verificación escribe `lastRequest` en el mismo pedido).
> `sesionDesde` reconoce `Bearer pnx_…` antes del `getSession` y verifica con `verifyApiKey`
> (`platform/tokens-de-agente.ts`); el rol se mira de nuevo en cada pedido, y si el de hoy ya no admite
> el alcance (developer: los dos; buyer: `lectura`; el resto, ninguno), 401. El canal y
> `{ tokenId, nombre }` los pone `filaDeAudit` desde un `AsyncLocalStorage` que abre `authenticate` (o
> `guardOrpc`): ningún handler los pasa, y los dos `INSERT` de audit a mano pasaron a `auditDonde`. Los
> tests, en `test/tokens-de-agente.test.ts`, incluida una subida por Multer que deja `agente`.
>
> **Tres desvíos de lo escrito arriba:**
> - **El alcance se aplica en toda la API, no solo en `tools/list`**: el token es una credencial
>   bearer que sirve también contra la API directa, así que `authorize` y `guardOrpc` cruzan el
>   alcance con la clase de la ruta (R2) y responden 403 antes de mirar el rol: `lectura` solo llega a
>   `lectura`; `escritura`, a todo lo que no es `nunca`. Una ruta sin clase es `nunca`. P3 filtra
>   `tools/list` con la misma función, `alcancePermite` (`platform/agente.ts`).
> - **El comando tiene tres acciones**: `agente:token emitir <email> <nombre> <lectura|escritura>`,
>   `revocar <tokenId>` y `listar <email>` (sin el hash). Emitir y revocar escriben
>   `ISSUE_AGENT_TOKEN` y `REVOKE_AGENT_TOKEN` sobre el `User`; si el audit de la emisión falla, la clave
>   se revoca antes de salir. El email no se imprime.
> - **Revocar es `enabled = 0`**, no `revokedAt`: la fila queda y verificarla da `KEY_DISABLED`.

### R6 — Lo que devuelve una tool

- **Montos**: el input de toda tool con dinero lleva `priceMinorUnits` con la descripción explícita
  (*"integer, minor units: USD 1,200.00 = 120000"*), y la respuesta lo devuelve junto al monto
  formateado con `Intl` en el idioma del usuario, para que el agente pueda mostrarlo y confirmar.
  Cierra O4.
- **Fechas**: el input acepta solo ISO 8601 con zona; la respuesta devuelve UTC y el formato del
  idioma del usuario. Cierra O5.
- **Datos personales**: cada tool devuelve una proyección mínima. Los compradores salen por id
  opaco y nombre de pila, sin email ni teléfono, salvo en la tool que existe para eso. Cierra O18 en
  lo técnico; lo legal, en R0.
- **Texto de otros usuarios**: va en un campo marcado (`textoDeTerceros`) y la descripción de la tool
  dice que es dato, no instrucción. **Mitiga O16, no lo cierra**: ninguna marca impide que un modelo
  la obedezca. Lo que lo acota de verdad es R2 (lo grave es `nunca`) y R4 (lo caro tiene cuota).
- **Errores**: el código de `ERROR_CODES` más su texto en inglés del diccionario de la web
  (`en-US`), resuelto en el servidor solo para `/mcp`. Cierra O7.

> **Hecho el 2026-12-01** (`platform/respuesta-de-agente.ts`, `test/respuesta-de-agente.test.ts`).
> `paraAgente(respuesta, idioma)` recorre el JSON que la API ya devuelve y aplica una regla por
> nombre de campo (`TRATO_DE_CAMPOS`): `quitar` (email), `nombreDePila`, `deTerceros`
> (`{ textoDeTerceros }`), `fecha` (ISO UTC más `<campo>Formatted`) y `seguro`. Cada `…MinorUnits`
> suma `<base>Formatted` con la moneda de al lado, `minor / 100` como la web pero con centavos.
> **Fail-closed por test**: todo campo de texto de una respuesta 2xx de una ruta que no es `nunca`
> tiene trato, leído del OpenAPI vivo; el primer cruce encontró tres del dossier que el barrido a
> mano no había visto. La entrada: los `…MinorUnits` y `currency` llevan la descripción de
> `packages/shared/src/descripciones.ts`, y el test lo exige.
>
> **Tres desvíos de lo escrito arriba:**
> - **Errores**: `errorParaAgente` devuelve el código, el `message` en inglés que ya manda la API y
>   su `data`, no el texto del diccionario: la mitad de los códigos ahí son `error.generic`, *"algo
>   salió mal"*, y al agente no le dice nada. No es copy nuevo: el mensaje ya viaja en cada error.
> - **Ninguna tool devuelve email**, tampoco "la que existe para eso" (D-107).
> - **El idioma** lo recibe la función: el usuario no tiene idioma guardado (`es-AR` o `en-US`).
>
> **Y un arreglo que no esperaba a `/mcp`**: la entrega estimada del alta era `z.string()` libre y el
> handler hacía `new Date(...)`. V8 lee *"marzo 2028"* como el 1/3 a las 03:00 UTC y *"next spring"*
> como fecha inválida, y las dos pasaban. Ahora acepta fecha ISO (lo que manda el selector de la
> web) o instante ISO en UTC, y el resto es 400.

### R7 — `/mcp`

- **Streamable HTTP sin estado**, montado en la API actual antes de `routerOrpc`. Sin servicio nuevo.
- **Las tools se generan, no se escriben**: una por procedimiento de clase `lectura`, `libre` o
  `ancla`, con el input del schema de `packages/shared` que ya valida esa ruta y las anotaciones de
  MCP derivadas de la clase (`readOnlyHint`, `destructiveHint`, `idempotentHint`). Cierra O23.
- **La tool llama a la API por HTTP con el token de quien la usa** (loopback a `127.0.0.1:$PORT`),
  así `authorize()`, Zod, R3, R4 y el audit corren igual que para la web. Cierra O8 sin esperar a A4.
  Cuando A4 termine, la llamada pasa a `call(proc, input, { context })` con `guardOrpc` adentro; las
  tools no cambian.
- **`tools/list` filtra por el rol del token y por su alcance**: un buyer no ve tools de developer,
  y un token de `lectura` solo ve `lectura`. Cierra O24.
- **`MCP_HABILITADO`** (default `false`) en `platform/config.ts` y en los dos Blueprints, `false`
  en `render.mainnet.yaml` hasta que R0 diga otra cosa. Cierra O19.
- **Fuera de CORS** y con validación de `Origin`. Cierra O22.
- **Un span por tool** (`mcp.tool <nombre>`). Cierra O28.
- **Archivos fuera de v1** (O20): la evidencia se sigue subiendo por la web.
- **El test ID de una tool es su nombre**, y un test fija la lista completa como literal, igual que
  `route-guards.test.ts`. Renombrar una tool rompe ese test a propósito. Cierra O25 y O27.
- La dependencia entra con `pnpm audit` y Semgrep en verde, y su compatibilidad con Zod 4 probada
  antes de elegir versión. Cierra O21.

> **D-108 (2026-12-02):** `/mcp` se monta en Express ya, sin esperar al HttpApi, y los tokens de R5
> son el plugin `apiKey` de Better Auth solo si su spike lo confirma. El orden de la semana, en
> [`PLAN-2026-12-02`](PLAN-2026-12-02-la-semana-de-los-tres-frentes.md).

#### xmcp: probado el 2026-12-01, no cambia el plan todavía

El dueño pidió evaluar [xmcp](https://xmcp.dev) (basement.studio, MIT, v1.13.4 del 2026-11-26) para
R7. **Se probó**: una tool, el adaptador de Express, `xmcp build` y su cliente HTTP. `tools/list`
devolvió el input como JSON Schema con las anotaciones, y la tool leyó el `Authorization` del pedido
con `getRequestContext().http.headers`, así que puede reenviar el token del usuario a la API, como
pide este paso.

Lo que calza: Streamable HTTP sin estado, un hook `authorize` que filtra `tools/list` por política,
Zod 4, plugins de OAuth (Better Auth entre ellos) para `SPEC-702`, y que sigue por nosotros la
revisión 2026-07-28 del protocolo (`@modelcontextprotocol/server` 2.x).

Lo que no calza, medido en la prueba o leído en su documentación:

1. **Las tools son archivos** (`src/tools/*.ts`) que descubre el compilador; la API pública no
   registra tools por código. Acá las tools **se generan del contrato** (O23): habría que escribir los
   archivos con un generador propio antes de su build.
2. **Trae su compilador** (Rspack, `@xmcp-dev/compiler`), pide un `tsconfig.json` propio, emite
   CommonJS (la API es ESM: se importa por el default) y **manda telemetría por defecto**
   (`XMCP_TELEMETRY_DISABLED=1`). Es otro bundler en el build de la API, mientras el stack nuevo
   migra a Vite+.
3. **No tiene adaptador para el HttpApi de Effect**: Express, Next.js, NestJS, Fastify, TanStack Start
   y handlers Fetch (Hono y otros). Montar el handler Fetch en el HttpApi no se probó.
4. **Su plugin de Better Auth pide PostgreSQL y `middleware.ts`**, y `middleware.ts` no corre en modo
   adaptador. Postgres es la última fase del stack nuevo, con aprobación propia.
5. Pide `react` ≥ 19 como peer (las UIs de MCP Apps).

**Se decide en R7**, cuando estén el HttpApi y Better Auth: xmcp entra si (a) generar los archivos de
tools desde el contrato cuesta menos que registrar las tools con el SDK, (b) su handler Fetch se monta
en el HttpApi y (c) la credencial de Better Auth le llega a la tool sin su plugin, o Postgres ya está.
Si no, `/mcp` se arma directo sobre `@modelcontextprotocol/server`, que es lo que xmcp envuelve.
**Se decidió en P0, abajo.**

#### P0: el SDK oficial, no xmcp ni todavía el `McpServer` de Effect (2026-12-02)

> **`/mcp` se arma sobre `@modelcontextprotocol/server` 2.4.0**, montado en Express con
> `toNodeHandler` de `@modelcontextprotocol/node` 2.1.2, las dos con versión exacta. xmcp no entra.
> El `McpServer` que trae Effect 4.1.7 (`effect/ai`) tampoco, por ahora: se revisa con R4.

**El spike** (descartable, fuera del repo): un catálogo de dos tools escrito como dato (`lectura` y
`libre`, con su JSON Schema crudo, como saldría del OpenAPI), servido sobre Express 5 por cuatro
adaptadores. El cliente fue el oficial 2.4.0 en sus dos modos —el handshake 2025, **que es su default**,
y fijado en 2026-07-28—, con un `pnx_` de `escritura` y uno de `lectura`:

| Adaptador | Cliente 2025 (default) | Cliente 2026-07-28 | `tools/list` por alcance | `Authorization` hasta la API |
|---|---|---|---|---|
| SDK: `createMcpHandler` + `toNodeHandler` en Express | ✅ sin estado | ✅ | ✅ factory por pedido | ✅ `requestInfo` |
| **El mismo handler del SDK dentro de un `HttpRouter` de Effect** | ✅ sin estado | ✅ | ✅ | ✅ |
| `effect/ai`: `layerHttpRequestScoped` (sin estado) | ❌ `-32020` *MCP-Protocol-Version header is required* | ✅ | ✅ `visibility` | ✅ `middleware` |
| `effect/ai`: `layerHttp` con 2025-11-25 | ✅ **con sesión en memoria** | ✅ | ✅ | ✅ |

En todo caso que conectó, el token de `lectura` no ve `crear_unidad`, y llamarla igual da *tool not
found*.

**Los tres criterios de arriba, releídos con D6** (`/mcp` en Express, las tools por loopback):

- **(a) No lo cumple.** xmcp 1.13.4 sigue sin API pública para registrar tools por código. P2 las
  genera del OpenAPI vivo **al arrancar**; con xmcp habría que escribir archivos antes de su build
  (Rspack). Con el SDK es un loop: `registerTool(nombre, { inputSchema: fromJsonSchema(entrada),
  annotations }, handler)`.
- **(b) Con D6 la pregunta pasa a ser si lo que se monte hoy sigue sirviendo cuando Express salga
  (R4).** El handler del SDK es Fetch (`Request → Response`) y se probó dentro de un `HttpRouter` de
  Effect con tres líneas (`HttpServerRequest.toWeb` → `fetch` → `HttpServerResponse.fromWeb`).
- **(c) Lo cumplen los dos**: xmcp con `getRequestContext` (2026-12-01), el SDK con `requestInfo` en
  el factory.

xmcp es además el SDK con más cosas: pide `@modelcontextprotocol/server` ^2.3 como peer, y le suma un
compilador, telemetría encendida por defecto y `react` como peer, para UIs y un OAuth sobre Postgres
que acá no se usan.

**Por qué no el `McpServer` de Effect, si la app va a Effect:**

1. **Sin estado solo atiende la revisión 2026-07-28**, y el propio cliente oficial sigue abriendo con
   el handshake 2025 por defecto. Para atender a ese cliente, Effect pide `layerHttp`, que guarda la
   sesión en memoria: contradice "sin estado" (arriba) y se pierde con cada reinicio de Render. El SDK
   atiende el handshake 2025 sin estado (`legacy: 'stateless'`, su default).
2. **Está marcado `@stability unstable`**, y el carril E todavía no pasó el gate de E2: si el dueño
   dice que no, el MCP no tiene que caerse con él.
3. **No hace falta para migrar**: el handler del SDK se monta en el `HttpRouter`.

**Se revisa cuando Express salga (R4) y Claude Code y Cursor abran con 2026-07-28 por defecto.** En
ese momento el de Effect suma el middleware tipado (`CurrentUser` como servicio, sin leer el header a
mano) y la `visibility` como dato. Cambiar de librería cuesta un archivo si P2 y P3 respetan esto:

- **P2 produce dato, no tools del SDK**: un catálogo `{ nombre, descripcion, clase, metodo, path,
  entrada, anotaciones }`, con `entrada` como JSON Schema sacado del OpenAPI, sin un solo import de
  `@modelcontextprotocol/*`. El test de la lista literal fija el catálogo, no el servidor. La llamada
  por loopback (`llamar(tool, input, authorization)`) tampoco importa el SDK.
- **P3 es el único archivo que importa el SDK**: recorre el catálogo, registra con `fromJsonSchema`
  y filtra con `alcancePermite` en el factory de `createMcpHandler`, que arma un servidor por pedido:
  no hay estado que pase de un usuario a otro. La validación de `Origin` es la del SDK
  (`validateOriginHeader`), no una propia.

**Las dependencias** (O21): `@modelcontextprotocol/server` (Apache-2.0) trae `@modelcontextprotocol/core`
y `zod` ^4.2, que se deduplica con el del repo; el validador de JSON Schema viene en su bundle.
`@modelcontextprotocol/node` suma `hono` y `@hono/node-server`. `npm audit` sobre el árbol del spike dio
una sola alerta, `zod` < 4.6.6 (alta), que no traía el SDK sino el repo: se subió a 4.6.7 el mismo día. Importar el SDK en frío tarda ~170 ms; `effect/ai` más `effect/http`, ~500 ms.

#### P2: el catálogo, hecho el 2026-12-03

`catalogoDeTools(documento, rutas)` (`apps/api/src/platform/catalogo-de-tools.ts`) recorre el OpenAPI
de `buildOpenApiDocument` y deja una tool por operación `lectura` o `libre`, más el alta de proyecto
(`ANCLAS_DE_V1`). La clase y los roles salen de `rutasParaAgente()` (`lib/route-inventory.ts`): los
roles de su `authorize`, ninguno si no tiene (hoy, solo las públicas). Una operación sin ruta
declarada no entra.

- **El nombre es mecánico**: método y path sin `/api/v1`, cada `{param}` como `by_<param>`, en snake
  (`get_developer_projects_by_id_units`). Los `operationId` no sirven: se repiten entre routers.
- **`entrada`** es un objeto cerrado: los parámetros de path y query por su nombre, el header de
  idempotencia como `idempotencyKey` y el body bajo `body`. `parametros` dice dónde va cada uno,
  para que P3 arme la llamada sin releer el OpenAPI.
- **Los archivos no entran** (O20): ni lo que sube multipart ni lo que responde un 2xx sin JSON
  (descarga de evidencia, el PDF del dossier).
- **`resultadoDeTool(status, cuerpo, idioma)`** pasa un 2xx por `paraAgente` y un rechazo por
  `errorParaAgente`. La llamada por loopback queda para P3.
- **Para P3:** el catálogo trae todos los roles con su ruta (`admin` incluido, por el bypass de
  `authorize`); v1 es solo developer (R8) y ese filtro es de `tools/list`. `buildOpenApiDocument`
  vive en `scripts/`, que el build no emite: para generar el catálogo al arrancar, P3 lo muda a `src/`.

#### P3: `/mcp`, hecho el 2026-12-04

`routerDeMcp` (`apps/api/src/platform/mcp.ts`, el único archivo que importa el SDK; se carga en el
primer pedido con `MCP_HABILITADO`) se monta en `app.ts` **antes que CORS y que `express.json()`**: no le contesta a un navegador y el SDK lee su
propio body (4 MiB de techo). El pipeline, en orden:

1. **`MCP_HABILITADO`** (default `false`, `"false"` en los dos Blueprints): apagado, el pedido sale
   del router y es el 404 de la app. Se lee en cada pedido.
2. **`Origin`** con `validateOriginHeader` del SDK y allowlist vacía: todo `Origin` presente, también
   `null`, es 403. Los clientes MCP no mandan `Origin`.
3. **Solo un token de agente** de un rol de `ROLES_DE_V1` (`developer` y, desde P6, `buyer`): sin credencial o con un
   token revocado o vencido, 401 con el mensaje de `sesionDesde`; con la sesión de la web, 401; con
   un `pnx_` de otro rol, 403 (el buyer entra desde P6).
4. **El limitador por usuario**: `MCP_RATE_LIMIT_MAX` pedidos cada 15 min por `userId` (default 300,
   los dos Blueprints), 429 pasado el tope. Cada `tools/call` es un pedido.
5. **`createMcpHandler` + `toNodeHandler`**, sin estado: atiende el handshake de 2025 (el default del
   cliente oficial) y el de 2026-07-28; `GET` y `DELETE` son 405. El factory arma un `McpServer` por
   pedido con solo las tools que `toolVisible` deja: `alcancePermite` contra la clase y el rol contra
   los de la ruta. Lo que necesita de quien llama le llega en `AuthInfo.extra`.

Cada tool es un `fetch` a la API misma por el puerto en el que entró el pedido (`127.0.0.1` y
`req.socket.localPort`), con el mismo `Authorization`, el `Idempotency-Key` si vino y el
`Accept-Language` del pedido a `/mcp` (`es` → `es-AR`; el resto, `en-US`). La respuesta pasa por
`resultadoDeTool`; un cuerpo vacío (204) es `null`. Cada llamada es un span `mcp.tool <nombre>` con
el status HTTP.

**El catálogo se arma una vez por proceso, en el primer pedido**, con `buildOpenApiDocument`, que
pasó de `scripts/generate-openapi.ts` a `src/platform/openapi.ts` (el script solo escribe el
archivo). Al entrar al umbral de coverage perdió las ramas que ninguna ruta de Express alcanza hoy
(un 204, un `query` en `REQUEST_SCHEMAS`, una ruta pública, un parámetro sin schema), y el OpenAPI
generado no cambió.

Tests: `test/mcp.test.ts`, contra `app` con supertest, incluida la idempotencia del alta y el audit
con `canal = agente`. Medido además sobre el `dist` con el `startCommand` de producción: un developer
con `escritura` ve 39 tools.

**Cuatro desvíos de lo escrito arriba:**

- **`/mcp` no acepta la sesión de la web**: R7 habla del "token" de quien llama, y la sesión de la
  web vive en `sessionStorage` (`SPEC-606`). Si un día un cliente MCP entra con OAuth, es `SPEC-702`.
- **Un rol fuera de v1 recibe 403, no una lista vacía**: un `McpServer` sin tools no publica la
  capacidad, y para el cliente sería un error opaco.
- **El limitador es solo de `/mcp`** (`MCP_RATE_LIMIT_MAX`), no el `USER_RATE_LIMIT_MAX` de R4 sobre
  toda ruta que muta: la API directa con un token sigue sin limitador por usuario, como la web.
  Llevarlo a toda la API es de R4 del stack nuevo (D-108), donde vive el transporte.
- **`MCP_HABILITADO` fue `false` también en Preprod hasta pasar P5**, que corre en local (D7): no
  había razón para tener `/mcp` abierto en un servicio público antes de verificarlo.

#### P5: el guion, corrido el 2026-12-04 — verde salvo la cadena

En local, sobre una base nueva sembrada con `db:seed` (`DATABASE_URL` en un directorio temporal),
`ANCHOR_MODE=real`, `CARDANO_NETWORK=Preprod`, `MCP_HABILITADO=true` y `ANCHOR_DAILY_QUOTA=10`, con
dos tokens de `developer@example.com` emitidos con `agente:token`. **El cliente fue Claude Code**
(`claude -p` con `--mcp-config` apuntando a `http://localhost:4100/mcp` y `--strict-mcp-config`), con
el pedido de §Verificación en castellano; las comprobaciones de bordes, un script JSON-RPC.

| Qué | Resultado |
|---|---|
| `tools/list` | `escritura`: 39 tools; `lectura`: 31, ninguna mutación. Ninguna certifica, firma ni acepta |
| El pedido, por Claude Code | proyecto, 10 etapas, 3 unidades con `priceMinorUnits = 12000000` y una invitación |
| Audit | `CREATE_PROJECT`, `CREATE_UNIT` y `CREATE_INVITATION` con `canal = agente` |
| Repetir el alta con la misma `Idempotency-Key` | la primera respuesta, mismo `id`; proyectos, eventos y unidades sin cambio |
| La misma clave con otro body | 409 `IDEMPOTENCY_KEY_REUSED` |
| Un segundo alta, con la cuota en 10 ya usada | 429 `ANCHOR_QUOTA_EXCEEDED` |
| Un token de `lectura` llamando a una mutación | `Tool … not found`: no la ve |
| El token revocado | 401 |
| **Los 10 anclajes** | **`Failed`**: el puerto arrancó en modo `disabled` porque la `BLOCKFROST_API_KEY` local es inválida (403 `Invalid project token`; ver `packages/cardano/CLAUDE.md`). **Es la misma clave que tiene `propnexus-api` en Render**, que por eso tampoco ancla en Preprod desde por lo menos el 2026-11-30 (`RUNBOOK-deploy.md` §Incidentes) |

El agente reportó bien la falla: avisó que ninguna etapa tenía TXID y no dio el proyecto por
registrado.

#### P5, la cadena: repetido el 2026-12-04 con Koios — verde

Lo mismo, con `CARDANO_PROVIDER=koios` (D-111) en vez de la clave muerta, y la wallet de servicio de
Preprod (9.731 tADA). **El primer alta dejó 8 de 10 `Confirmed` y 2 `Failed`** con *"All inputs are
spent"*: Koios reparte `submittx` entre nodos y una tx encadenada cayó en uno que no había visto a la
madre. Con el reenvío de la misma tx firmada (`enviarReintentando`), **el segundo alta (proyecto
`torre-demo-mcp-2`, 2 unidades) dejó 10 de 10 `Confirmed`** con TXID, y dos de ellos
(`d9c4fe3f…a9ee`, `279d2d4d…04e6`) aparecen en `tx_status` de Koios con confirmaciones: la cadena, no
nuestra base. El agente esperó consultando las etapas y reportó estado y TXID de cada una.

**Para repetir la demo** (todo local, costo cero), desde `apps/api`:

```bash
export DATABASE_URL=file:/tmp/demo/demo.db             # una base nueva, aparte de dev.db
pnpm db:migrate && pnpm db:seed
pnpm agente:token emitir developer@example.com demo escritura   # imprime el pnx_ una sola vez
DATABASE_URL=$DATABASE_URL PORT=4100 ANCHOR_MODE=real CARDANO_NETWORK=Preprod \
  CARDANO_PROVIDER=koios MCP_HABILITADO=true npx tsx --import ./src/instrumentation.ts src/server.ts
```

y en otra terminal, `claude -p "<el pedido>" --mcp-config mcp.json --strict-mcp-config`, con
`mcp.json` apuntando a `http://localhost:4100/mcp` y el header `Authorization: Bearer pnx_…`. La
`SERVICE_WALLET_PRIVATE_KEY` la lee de `apps/api/.env`.

Dos cosas que el guion mostró, cerradas el 2026-12-16:

- **`totalUnits` es lo que se declara en el alta, no un conteo**, y así lo pide el diseño (M2-D1
  §Screen Tree: *"number of units"* en el formulario; capturas 34b y 35). No había un cálculo que
  arreglar: el agente no sabía que tenía que mandarlo. Ahora el campo lo dice en el schema de la tool
  (`UNIDADES_DECLARADAS`).
- **`ISSUE_AGENT_TOKEN` y `REVOKE_AGENT_TOKEN` llevan `origen: "comando"` en su metadata.** `canal`
  sigue en `web`: la columna solo admite `web` y `agente` (0017), y un tercer valor obliga a rehacer
  la tabla de audit en las dos bases. Lo que `canal` promete es separar al agente del resto.

#### P6: el buyer, solo lectura, hecho el 2026-12-16

`buyer` entra a `ROLES_DE_V1`. Su alcance ya lo acotaba la emisión: `rolPermite` le da `lectura` y
nada más. Ve **24 tools, ninguna que mute**, medido sobre el `dist` con el `startCommand` de
producción y la base de demo; ninguna respuesta trae un email.

**Lo que P6 encontró en la API, y no era del MCP:** `GET /projects/:id` y `GET /projects/:id/members`
le devolvían a un comprador el email y el nombre completo de los demás compradores del proyecto. La
web no los mostraba (solo el panel del admin lee `members`), pero viajaban. Ahora un buyer recibe al
developer, al certifier y a sí mismo, y el certifier a ningún comprador (M2-D1 §Cross-role data
isolation; `miembrosDe`). Por lo mismo, `GET /contracts/:contractId/releases` es del dueño del
contrato, del developer del proyecto y del admin: antes alcanzaba con ser miembro y saber el id.

#### Preprod, encendido el 2026-12-16

`MCP_HABILITADO=true` en `render.yaml`: esperaba a P5. En mainnet sigue en `false` hasta que un
abogado revise el texto (D-107), y `render-config.test.ts` fija los dos valores. Cómo se emite un
token y se conecta un cliente, en `RUNBOOK-deploy.md` §1.6.

#### El primer token de Preprod, el 2026-12-28 (MCP-TOK)

Emitido con el comando de `RUNBOOK-deploy.md` §1.6 para la cuenta demo de developer, con alcance
`lectura`, y revocado al terminar. Contra `https://propnexus-api.onrender.com/mcp`:

| Qué | Resultado |
|---|---|
| Claude Code (`claude -p` con `--strict-mcp-config`) | listó los 7 proyectos de la cuenta y leyó las 10 etapas de `Torre Contrato v2 (test)` con sus TXID |
| `tools/list` | 31 tools, todas `readOnlyHint` |
| Una mutación por tool, y la misma directo contra la API | `Tool … not found` · 403 |
| Emails en la lista de proyectos | ninguno |
| Con `Origin` · sin token · con el token revocado | 403 · 401 · 401 |

**No se probó `escritura` contra Preprod:** el alta con anclajes sigue probada solo en local (§P5). Y la
prueba mostró algo que no es del MCP: ese día la API había arrancado sin anclaje (`MCP-ANC` en
`ROADMAP.md`, resuelto el mismo día), y por eso tres etapas ya confirmadas en la cadena salían `Pending`.

### R8 — v1, y lo que no entra

**v1 = developer, primero en Preprod y después en mainnet (D-107): `lectura` + `libre`, más el alta de proyecto como única `ancla`**, con
R3 y la cuota de R4 como freno. Con eso "creá tal proyecto, con estas 12 unidades e invitá a estos
compradores" funciona de punta a punta.

**No entran en v1:** las otras `ancla` (transiciones de stage y liberaciones: afirman avance de obra
y tienen que pasar por la confirmación de una persona, que es una spec aparte: *elicitation* de MCP si
el cliente la soporta, o una acción pendiente que se confirma en la web), los otros roles, mainnet y
los archivos. **`nunca` no entra nunca** mientras D-026 diga lo que dice.

### Orden y costo

| Paso | Depende de | Estimación gruesa |
|---|---|---|
| R0 | — | una conversación |
| R1 | — (ya planeado) | lo que diga `PLAN-2026-12-01` |
| R2 | R0 | 1 día |
| R3 | R1 | 1–2 días |
| R4 | R0 | 1 día |
| R5 | R0, backup de las dos bases | 2–3 días |
| R6 | R2 | 1–2 días |
| R7 | R2–R6 | 2–3 días |
| R8 (v1 en Preprod, verificado) | R7 | 1 día |

Son ~2 semanas sobre R1, sin contar OAuth (O10), que sería una spec aparte de 1–2 semanas más.

## Invariantes

1. **El agente nunca puede más que su usuario**: toda tool pasa por los mismos guards que la web.
   Ningún camino del MCP llama a un procedimiento sin su guard.
2. **Lo que atestigua, consiente o destruye no se expone** (clase `nunca`), y una ruta sin clase es
   `nunca`.
3. **Ningún token en claro en la base ni en un log**; el token no lleva datos personales.
4. **El audit dice el canal** de toda mutación hecha por un agente.
5. **Lo que ancla tiene cuota y clave de idempotencia** antes de que un agente pueda llamarlo.
6. **Mainnet no tiene MCP** sin una decisión escrita que lo habilite (D-107 lo habilita, después de
   verificar R8 en Preprod).
7. **El hash lo calcula el servidor**; ninguna tool acepta un hash como input para anclarlo.
8. **Nada de lo que devuelve una tool es instrucción** para el agente que la llama, y la spec no
   finge que una marca lo garantiza.

## Decisiones que pide (R0)

> **Respondidas el 2026-12-01 (D-107):** 1, tokens primero y OAuth en `SPEC-702` · 2, solo developer
> · 3, el alta entra · 4, mainnet también · 5, **abierta**, se decide antes de encender en mainnet ·
> 6, hay consumidor: se hace entero. **La 5, cerrada el mismo día:** se minimiza (R6) y el developer
> acepta al emitir el token que responde por lo que su agente manda a su proveedor; un abogado revisa
> ese texto y la política de privacidad antes de mainnet. **R5 y R7 esperan al stack nuevo** (Better
> Auth y HttpApi), que está en marcha (D-107).

1. **¿Quién maneja el agente?** Developers técnicos con Claude Code o Cursor → R5 (tokens). Usuarios
   en claude.ai o ChatGPT → OAuth 2.1, spec aparte. **Recomendación: R5 primero**; sirve igual
   cuando llegue OAuth.
2. **¿Qué roles en v1?** **Recomendación: solo developer.** Admin, nunca.
3. **¿El alta de proyecto entra en v1** con cuota e idempotencia, o espera la confirmación humana
   como las demás `ancla`? **Recomendación: entra**; es el caso que pidió el dueño y sus anclajes no
   afirman nada del mundo real, solo que el stage existe.
4. **¿Mainnet?** **Recomendación: no** hasta tener uso medido en Preprod.
5. **Datos personales hacia un proveedor de LLM**: ¿qué dice la política de privacidad y quién lo
   consiente? Es una decisión legal, no de código; R6 achica lo que sale, no lo vuelve legítimo.
6. **¿Hay un consumidor concreto hoy?** Si no, R1–R4 se hacen igual (sirven a la web) y R5–R8
   esperan.

## Fuera de alcance

OAuth 2.1 (spec propia si R0 lo elige) · la confirmación humana de las `ancla` restantes · subir
archivos por MCP · la pantalla de tokens · otros roles · mainnet · un MCP público de verificación sin
sesión (otra idea, más barata, que no es lo que se pidió).

## Verificación (al implementar)

- `pnpm verify:all` y CI en verde; coverage 100 sin `v8 ignore`.
- El test de clases falla si una ruta que muta no tiene clase; el de tools falla si cambia la lista.
- Contra Preprod, con un token de developer y Claude Code: "creá el proyecto X con 3 unidades a USD
  120.000 e invitá a Y" termina con un proyecto, 10 anclajes confirmados, 3 unidades con
  `priceMinorUnits = 12000000` y una invitación, y el audit dice `canal = agente`.
- El mismo pedido repetido con la misma `Idempotency-Key` no crea nada. Pasada la cuota, 429.
- Con el mismo token, `tools/list` no muestra certificar, firmar ni aceptar. Un token de `lectura`
  no ve ninguna mutación. Un token revocado da 401.
