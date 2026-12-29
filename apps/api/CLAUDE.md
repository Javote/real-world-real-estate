# apps/api — la API

> Se carga solo al tocar este subárbol. Las reglas duras (Zod, dos capas de auth, `AuditLog`,
> bcrypt, uploads, idempotencia, claves de traducción) están en el `CLAUDE.md` de la raíz.

Express 5 + oRPC + Zod + Better Auth + bcrypt(10) + Multer 2.x + Kysely/SQLite (`@libsql/client`), base
`/api/v1`. ESM (D-102). Los paths van **scopeados por rol** y salen de M2-D5 §4-6; fuera del
backlog quedan el CRUD de `/projects` y `/users` (admin, `SPEC-221`).

## Checklist de un endpoint nuevo

Desde A3 (SPEC-615), un módulo vive en `modules/<módulo>/` e implementa su contrato de
`packages/shared/src/contract/` (path, input, output, errores y `meta.guard`): `rules.ts` puro,
`queries.ts` con el ejecutor, `casos.ts` con efectos sobre los servicios de `platform/servicios/`
que fallan con `ERRORES`, y `router.ts`, una línea por procedimiento y sin importar `db`, que corre
cada caso con `correr` (`platform/servicios/correr.ts`): el error con tag sale como el del contrato
con el mismo código. Se monta en `routerRaiz` (`platform/router.ts`) y `route-guards.test.ts` lo lee
de la `meta`. El molde son los cinco módulos de `modules/` (`dossier`, el piloto de E2; `disputas`,
`encuestas`, `metricas` y `notificaciones`, E1b). Ya no hay `Result`: un caso que falla lo dice en su
tipo. Lo de abajo es la forma Express, la de los módulos que todavía no se mudaron (A4, `SPEC-616`).

**El destino es el HttpApi de Effect** (E3, `SPEC-802`): el endpoint se declara en
`packages/shared/src/http-api/` (su grupo, con `.annotate(ReglaDeAcceso, …)` y
`.annotate(ClaseDeLaRuta, …)`, el middleware `Autorizacion` y sus errores con `errorDeclarado`), se
implementa con una línea en `platform/http-api.ts` (`HttpApiBuilder.group`) y sale del contrato de
oRPC en el mismo commit. El inventario de rutas, el OpenAPI y el catálogo del MCP lo leen solos. Un
query numérico lleva `queryConSuTipo` o su OpenAPI dice `string`. Qué ya se mudó: `SPEC-803`.

1. Schema Zod en `packages/shared` **antes** que el endpoint (regla 6).
2. **`authorize({ roles, acceso })`**, los dos obligatorios (D-088): `"soloRol"`,
   `{ proyecto, membresias }`, `{ dueño }`, `{ alguna: [...] }` o `{ scopeEnQuery: "<el filtro>" }`.
   Si tu query filtra por el usuario o por `projectScope`, es `scopeEnQuery` y el texto nombra el
   campo. Nunca un `if` de autorización suelto en el handler.
3. `safeParse` → 400 con `error.flatten()`.
4. Un path param con nombre nuevo va a `packages/shared/src/params.ts`, a su `router.param(...)` y a
   `PARAM_SCHEMAS` de `platform/openapi.ts` (sin él, el OpenAPI y el catálogo del MCP rompen).
5. `writeAuditLog` si es mutación relevante, con el `txid` en el metadata si ancla.
6. Test del camino feliz y de cada rechazo.
7. Path y test ID **idénticos** a los de M2-D5.
8. La ruta entra en el literal de `test/route-guards.test.ts`: sumarla es la revisión de sus guards.
   Y declara su clase de agente (SPEC-701 R2): `meta.agente` en el contrato, o
   `CLASE_DE_AGENTE_EN_EXPRESS` (`platform/agente.ts`) si es de Express. Sin clase es `nunca`, y
   `test/clase-de-agente.test.ts` se pone rojo. Si no es `nunca`, cada campo de texto nuevo de su
   respuesta entra en `TRATO_DE_CAMPOS` (`platform/respuesta-de-agente.ts`): ¿es un dato de contacto,
   el nombre de una persona, texto de otro usuario, una fecha o seguro? Y si no es `nunca` es una tool del MCP: entra en
   el literal de `test/catalogo-de-tools.test.ts`.
9. Si valida con `safeParse` a mano (no oRPC), su schema va a `REQUEST_SCHEMAS` de
   `platform/openapi.ts`.

## Trampas

**Autorización y dominio**

- **Una regla sobre el valor del body no la modela `authorize()`**: por eso `PATCH /stages/:id/state`
  rechaza con 403 todo lo que no sea `→ InProgress` para un no-admin; certificar y observar son del
  certifier (M2-D1 §4).
- **`auditScope` es fail-closed**: una entidad nueva en el audit log no aparece hasta sumarla al
  mapeo. `User` queda afuera por diseño.
- **El bypass de `admin` vive adentro de `projectScope`/`auditScope`/`evaluarDueño`**, en ningún otro
  lado, y un dueño `null` es 403.
- **La cola del notary es compartida**: `/dossiers/:id`, `/sign` y `/reject` no tienen regla de
  pertenencia, y los listados filtran por `signedById` como scope, no como autorización.
- **El notary firma y rechaza el `masterHash` que vio** (H9, D-026): va en el body, y si no es el
  vigente es 409 `DOSSIER_CHANGED` antes de reclamar nada. Repetir la firma con el hash firmado
  devuelve la existente (200); con otro, `DOSSIER_CHANGED`.
- **El dossier nace con la venta y ninguna lectura lo escribe** (SPEC-615): la fila entra en el lote
  de la aceptación con `masterHash` vacío, que es el hash de la última decisión del notary. El hash y
  el estado vigentes (un `rejected` cuyo hash cambió se lee `compiled`) se calculan al leer;
  `dossier-lecturas-sin-escrituras.test.ts` lo fija. Un seed o un test que planta una venta usa
  `sembrarUnidadVendida`, que crea el dossier igual.
- **Un dossier firmado muestra lo que existía al firmarse** (`insumosAlFirmar`): la evidencia y las
  liberaciones posteriores a `signedAt` tienen su propio anclaje y no entran, o el hash recalculado
  deja de coincidir con el firmado (pasó en mainnet con el release de UF 12 · 5°A). No cubre una
  etapa que se complete después de la firma: eso pediría guardar los artefactos al firmar.
- **Un seed que planta a mano una fila que el producto crea esconde el bug del endpoint** (pasó con
  la membresía `buyer` al aceptar una invitación). Antes de sembrarla, preguntá qué endpoint la crea.
- **Un schema local que coincide con el compartido se queda atrás en silencio**: importá el de
  `packages/shared`.
- **Una FSM terminal no protege a los otros pipelines**: subir evidencia a un stage `Completed` da 409
  `STAGE_ALREADY_COMPLETED`; `Observed` sigue aceptando. El estado se mira tres veces, la última en
  el `WHERE` del `INSERT`: las dos lecturas de antes quedan viejas mientras el archivo sube.
- **El hilo es un subconjunto de `eventIndex`**: los `EVIDENCE_ANCHOR` comparten el contador, y
  todo evento nuevo lo toma con `siguienteIndice` (`domain/anchoring.ts`), en la misma sentencia que
  inserta: un `max + 1` leído antes choca con el de al lado (AUDITORIA-2026-12-01 H1). La
  cabeza del hilo es `cabezaDelHilo`, que filtra `outputRef is not null`; un txid no es un hilo.
- **Un stage sembrado directo en la base no tiene hilo**: su transición queda `Failed` en silencio.
  Mirá `hasOnChainThread` antes de usarlo en una demo; sin hilo, `retry-anchor` solo re-mintea en
  `Pending`.
- **El hilo va como mucho un evento atrás del registro** (H2): si una transición quedó `Failed` o en
  vuelo, la siguiente primero llama a `sincronizarHilo`, que adopta o ancla en orden de `eventIndex`,
  y si no lo pone al día responde 409 `STAGE_THREAD_BEHIND`. Un anclaje en vuelo no se pisa hasta
  `RECLAMO_DEL_HILO_MS`. `retry-anchor` y `repararHilosSospechosos` usan la misma función.
- **Un anclaje por commitment `Failed` o declarado vencido se reancla** (H10, H11): `reanclar(eventId)`
  (`domain/anchoring.ts`) reclama con un `UPDATE` que lo deja `Pending` con `updatedAt` de ahora, y
  vuelve a mandar el `commitment` guardado. Firmar y liberar de nuevo lo llaman con `reanclarDe`, y
  `POST /evidence/reconcile` barre con `reanclarVencidos` (`reanclados` en la respuesta). La evidencia
  y los documentos no entran: su camino es `anclarEvidenciaUnaVez`. Un tipo nuevo por commitment suma
  su tipo a `REANCLABLES`, o queda sin vuelta.
- **Una etapa con fila en `StagePolicy` tiene hilo v2, sin fila v1** (D-112, `SPEC-901`): la fila
  nace en el lote del alta solo con `HILOS_V2`, y todo datum de la etapa sale de `datumDe`
  (`domain/stage-transition.ts`), que le pone la política con el operador donde no se configuró
  otro. Un `buildStageDatum` suelto sobre una etapa v2 arma un datum v1 y el hilo lo rechaza.
  **Antes de escribir una transición, `elHiloPuedeAvanzar` le pregunta al puerto
  (`firmaElOperador`)**: si solo alcanza el respaldo y el plazo no venció, 409
  `STAGE_POLICY_DEADLINE_NOT_REACHED` y nada se escribe (dueño, 2026-12-09).
- **Toda subida de evidencia va firmada con una passkey** (D-112, `SPEC-901` F4): sin el campo
  `signature` que verifique, 400 `EVIDENCE_UNSIGNED`. Un test que sube evidencia firma con
  `firmaPara(token, stageId, archivos)` (`test/helpers/passkey.ts`, un autenticador P-256 de
  software), y un agente no sube. **El rpID es el host del primer `WEB_ORIGIN`**: cambiar el dominio
  de la web invalida todas las passkeys.
- **Antes de anclar algo nuevo, definí cómo se vuelve del registro a su TXID**: `OnChainEvent.referenceId`.
- **Lo que ancla y se expone a un agente cuenta en la cuota** (`entraEnLaCuota`, SPEC-701 R4): va en
  el `WHERE` de la primera sentencia del lote, y los `OnChainEvent` entran en ese mismo lote. Un
  evento insertado después del reclamo no lo ve el alta de al lado. Hoy solo la usa el alta de
  proyecto.
- **Un lote de evidencia se ancla una vez**: el evento lleva el bundle en `referenceId` y solo el
  primer archivo en `evidenceId`. El anclaje de una evidencia sale de `anclajeDeLaEvidencia`; un
  join por `OnChainEvent.evidenceId` deja "Pendiente" al resto del lote (`anclaje-por-lote.test.ts`).
- **Toda lectura que devuelve `anchorStatus` reconcilia su alcance** (`reconciliarParaLectura`, D-077)
  y entra en `test/reconcile-on-read.test.ts`, que se mantiene a mano. Espera a la cadena 3 s en total
  (`PLAZO_POR_LECTURA`): lo que no entra sale "Pendiente". Un caso de Effect usa `reconciliarAlLeer`.
- **Un alta que un agente puede reintentar lleva `idempotente`** (`platform/idempotencia.ts`, SPEC-701
  R3) entre `authorize` y el handler, y entra al literal de `test/idempotencia.test.ts`: sumarla es
  revisar que su respuesta se pueda repetir. Guarda el 2xx antes de mandarlo y suelta la clave ante
  un error, así que el handler responde con un solo `end` (oRPC y `res.json` lo hacen); un stream no
  se guarda entero. El OpenAPI declara el header solo.
- **`crearBundle` es idempotente por contenido**: el acta vigente con el mismo root se devuelve, no se
  duplica.
- **`Project` no guarda su estado** (D-110, migración `0019`): sale de las etapas. Una respuesta
  con `Project` lo selecciona con `columnasDeProyecto()`, nunca con `selectAll` (le faltaría
  `status` y el schema de salida falla), y un filtro por estado usa `estadoDelProyectoSql()`.
- **Una respuesta con personas o con montos se piensa por quien la pide, no por la pantalla**:
  `miembrosDe` le daba a cualquier miembro el email de todos los compradores, y como la web no lo
  mostraba nadie lo veía. Ser miembro del proyecto no alcanza para los datos de otro comprador: los ven
  él, el developer y el admin (M2-D1 §Role Permission Matrix y §Cross-role data isolation).
- **`storagePath` nunca sale al cliente** (D-011): toda respuesta con `Evidence` usa
  `EVIDENCE_SAFE_COLUMNS`.

**La sesión (Better Auth, D-109)**

- **La sesión se lee en `sesionDesde` y en ningún otro lado**: `auth.api.getSession` con el header,
  sesión y usuario en una consulta (`advanced.database.joins`; sin eso son dos en serie). Rol e
  `isActive` son los de la base en ese pedido. `authenticate` la lee una vez por request aunque la
  ruta pase por dos routers.
- **La credencial es una fila de `Account`** (`providerId = 'credential'`, id `acc_<userId>`): se
  escribe con `guardarCredencial` (`platform/credencial.ts`), en el mismo `enLote` que el usuario. Un
  test o un seed que planta un usuario que tiene que entrar la planta así, o usa
  `usuarioConSesion` (`test/helpers/sesion.ts`), que además entra por `/auth/login`.
- **Desactivar a alguien corta sus sesiones** (`revocarSesiones`, en el lote del `UPDATE`); igual,
  `sesionDesde` rechaza un `isActive` falso en cada pedido. Cambiar el rol no necesita revocar.
- **Better Auth escribe `User` con sus propios `create`/`update`** (su API de admin): los hooks de
  `platform/better-auth.ts` dejan las fechas en ms. Sus tablas (`Session`, `Account`, `Verification`,
  `ApiKey`) guardan fechas como texto ISO; nadie más las lee.
- **Su handler HTTP no se monta**: no hay `/api/auth/*` ni alta pública. Lo que se use de Better Auth
  pasa por una ruta nuestra, que valida con el contrato y escribe el audit.
- **Sin `BETTER_AUTH_SECRET` no arranca ni la API ni la migración** (D-042).
- **Un `Bearer pnx_…` es un token de agente, no una sesión** (SPEC-701 R5): `sesionDesde` lo verifica
  con `verifyApiKey` y la `Sesion` lleva `agente`. Su alcance se cruza con la clase de la ruta
  (`alcancePermite`) en `authorize` y en `guardOrpc`, antes que el rol: por eso una ruta nueva
  declara su clase, o para un token es `nunca`. Los tokens se emiten y revocan con
  `pnpm --filter @plataforma/api agente:token`.
- **`/mcp` es solo para un `pnx_` de developer o de buyer (este, solo lectura)**, encendido en Preprod
  y apagado en mainnet por `MCP_HABILITADO` (SPEC-701 §P3 y §P6, D-107). Va antes que CORS y que
  `express.json()`, rechaza todo `Origin`, y sus tools llaman a la API por loopback con el mismo
  `Authorization`, así que pasan por los guards de siempre. El catálogo se arma en el primer pedido y
  queda para todo el proceso: una ruta nueva aparece en `/mcp` al reiniciar.
- **El canal del audit sale del contexto, no del handler**: `authenticate` y `guardOrpc` corren el
  resto de la request con `conAgente` (`platform/canal.ts`), y `filaDeAudit` pone `canal` y
  `{ tokenId, nombre }`. Un audit que no pasa por `platform/audit.ts` queda `web` aunque lo haga un
  agente: un `INSERT` condicional usa `auditDonde`, no un `insertInto("AuditLog")` a mano.

**Express, oRPC y errores**

- **El router oRPC raíz atiende antes que Express**: lo que no conoce sigue de largo con `next()`, y
  cada request suma un span `routerOrpc`. Una ruta en los dos lados es un error de `rutasConGuards`.
- **El HttpApi (`montarHttpApi`) va detrás de CORS y antes que `express.json()`, oRPC y Express**:
  lee su propio cuerpo (100 KB, el 413 de Express por `Content-Length`). Un `/:id` suyo que se trague
  un path de otro router pone rojo `rutasConGuards` (`SPEC-803`).
- **El guard del HttpApi es `guardar`** (`platform/http-api.ts`), los mismos pasos que `guardOrpc`
  y con los cuerpos de error de oRPC literales (`test/http-api.test.ts`). La sesión se resuelve en el
  montaje, para correr el handler adentro de `conAgente`; el middleware la lee de un
  `AsyncLocalStorage`. Corre antes del decode del payload: una regla que lee el body es un 500.
- **El `HttpApiSchemaError` del decode no está en el tipo del handler**, y `Autorizacion` lo recibe
  envuelto en el `HandlerError` privado del builder (`Publico`, crudo): sin `errorDelDecode`, el 400
  sale vacío.
- **Un endpoint público del HttpApi lleva `.middleware(Publico)` y `{ sinSesion: true }`**, y su
  limitador va en `app.ts` delante de `montarHttpApi()` (el login, `SPEC-803`). Un error que también
  declara un middleware no se repite en el endpoint: el OpenAPI lo nombra distinto según lea `dist`
  o el fuente.
- **El guard de un procedimiento corre antes de validar el input** (`guardOrpc`): sin sesión es 401
  aunque el body sea inválido. Un middleware que se agregue antes de `.input()` corre con el input
  crudo; `test/guard-orpc.test.ts` fija el orden.
- **El orden de montaje en `app.ts` es semántico**: un `router.use(guard)` corre para todo lo que le
  entra. Cada router con guard va bajo su prefijo, y los que lo comparten declaran los mismos guards.
- **Una restricción de la base es 409/400, no 500**: lo mapea `errorHandler` (`codigoDeRestriccion`).
  Un `select` previo no alcanza con requests concurrentes.
- **oRPC escribe su propio 500 y nunca llama a `next(err)`**: un procedimiento que inserta contra un
  índice único envuelve el insert con `relanzarRestriccionComoOrpc`.
- **El parser multipart de oRPC bufferea todo sin límite**: las rutas de archivos siguen con Multer.
- **Sentry ve el error antes que `errorHandler`**: filtra con `statusDeError(err) >= 500`, la misma
  clasificación compartida.
- **Un error del parser del body es del cliente**: `errorDelCliente` lo reconoce por el `expose` de
  `http-errors` (400 JSON mal formado, 413 body grande). Un `status` sin `expose` sigue siendo 500.
- **CORS lista los métodos a mano en `app.ts`**: un método nuevo en la web se suma ahí, y se prueba
  desde un navegador (`curl` no hace preflight).
- **`req.params[x]` es `string | string[]`** con Express 5.
- **Un body de archivo es `(await fs.promises.open(p)).createReadStream()` con `close()` en un
  `finally`**: `fs.createReadStream(path)` abre tarde y su `ENOENT` sale sin listener.

**Módulos, Kysely y la base**

- **Todo import relativo lleva `.js`** (`nodenext`), y un directorio, `/index.js`.
- **`tsc` no avisa de `require`, `__dirname` ni `module`**: `@types/node` los declara igual, pero en
  ESM no existen y fallan recién al arrancar. Van `import.meta.dirname` y
  `esPuntoDeEntrada(import.meta.url)` (`lib/punto-de-entrada.ts`).
- **Vitest verde no prueba que el build arranque**: resuelve con su propio loader. Un nombre que Node
  no encuentra en un paquete CommonJS aparece recién con `node`; lo agarra el smoke test de CI.
- **`lib/kysely.ts` y `lib/libsql-client.ts` son costuras de tests** (`vi.doMock`): se importa de
  ahí, no del paquete.
- **TypeScript hoistea los `import`**: `import "dotenv/config"` va primero, sin código intercalado.
- **`LibsqlDialect` recibe `{ url, authToken }`, no un `Client`**: trae su propia versión de
  `@libsql/client` y los tipos no casan.
- **El `LibsqlDialect` es el de `lib/libsql-dialect.ts`, no el del paquete**: el original usa el
  `SqliteAdapter` de Kysely, que pone un mutex global y vuelve serie todo `Promise.all` y toda request
  concurrente (`SPEC-610`; lo fija `test/viajes-por-request.test.ts`).
- **Las lecturas que salen juntas van en un solo viaje** (`LecturasJuntas`, en ese mismo dialecto): los
  `SELECT` de un `Promise.all` son un `batch` de lectura, y el span del pedido a la base queda en la
  traza de uno solo. Dos `await` seguidos que no dependen entre sí son dos viajes: van en un
  `Promise.all`. Sobre Turso, cada viaje de más son 2–3 ms de CPU, y el free tier tiene 0,1.
- **"Los proyectos de quien pide" es una subconsulta, no una lista de ids leída antes**:
  `proyectosDe(user, membresias)` (`routes/_shared.ts`) va directo en el `in`, y
  `agregadosDeProyectos` y `reconciliarParaLectura` la reciben igual.
- **Ninguna escritura usa `db.transaction()` sin `// transacción: <por qué>` en la línea de arriba**
  (`test/sin-transacciones-interactivas.test.ts`, SPEC-618). Sobre libSQL local, la que pierde una
  carrera tira `SQLITE_BUSY` y deja su cliente con una transacción abierta que se traga las escrituras
  siguientes; sobre Turso encola, pero retiene la escritura durante todos sus viajes. Un reclamo ("lo
  gana uno solo") es una sola escritura condicional, y lo que depende de que haya ganado va en el
  mismo `enLote` como `INSERT … SELECT … WHERE changes() = 1` (`changes()` es el de la sentencia
  anterior del lote) o `WHERE EXISTS` de una fila con id generado antes (el audit, el contrato). Para
  anclar, `anclarConReclamo` (`platform/anclaje.ts`).
- **Un `status` se escribe con `transicionar`** (`platform/transicion.ts`) **y la máquina de
  `packages/shared/src/maquinas.ts`**: `SET status = hacia WHERE status IN desde`, primero en el
  `enLote`, y lo que depende de que haya ganado va detrás con `changes() = 1`. Un `if` sobre el
  estado leído antes no es una guarda (AUDITORIA-2026-12-01 H4). Los pocos que no pueden (`Stage.state`
  con su CAS, firmar y rechazar el dossier, vender la unidad) están en el literal de
  `test/un-escritor-por-maquina.test.ts`: un `.set` con `status` o `state` fuera de esa lista lo pone
  rojo. Un `OnChainEvent` va por `MAQUINA_ANCLAJE`: el recibo le pone el TXID **sin cambiarle el
  estado**, y volver a anclar uno es `reclamar` (de `Failed`, o de un `Pending` vencido).
- **El audit y las notificaciones nuevas salen de `platform/`**: `audit(ejecutor, entrada)` devuelve
  la consulta sin ejecutar (sirve en una transacción y en un `enLote`); `auditSiGano` y `notifySiGano`
  van después del `UPDATE` que reclama y entran solo si ganó; `notify(ejecutor, entradas)` también,
  y va en el lote de la mutación que avisa: si falla, la deshace (SPEC-613 §La decisión). `writeAuditLog` y el `notify` de `domain/` son la forma vieja, escrita sobre las mismas piezas.
- **La base guarda los dominios de estado** (`0016_dominios_de_estado.sql`, H12): un `status`/`state`
  fuera de su enum, un `Completed` sin `certifiedAt`, un `Confirmed` sin `txid` o sin `blockTimestamp`,
  un `Failed` con `txid`, un `Resolved` sin `outcome`, vender sin `Contract` o una segunda invitación
  `pending` de la unidad no entran. Un test que planta filas las planta como el producto (una venta,
  con `sembrarUnidadVendida`), y un estado nuevo en un enum de `shared` va también a su trigger, o
  `migration-0016-dominios-de-estado.test.ts` se pone rojo. Si un trigger dispara es 500: se
  equivocó el código, no el cliente.
- **Un código de error nuevo va primero a `ERROR_CODES`** (`packages/shared/src/errors.ts`), o
  `test/error-codes.test.ts` se pone rojo; su clave tiene que existir en el diccionario de la web.
  Su error con tag de Effect (`ERRORES`, `platform/servicios/errores.ts`) sale solo de ahí.
- **Los servicios de Effect (`platform/servicios/`, E1a) envuelven las piezas de `platform/` y
  `lib/db.ts`, no las reemplazan**: `Db.enLote` es el `enLote` de siempre y `Db.layerTest(kysely)`
  cambia el Kysely pero no la conexión del lote, como un `Contexto` con otro `db`. `effect` se escribe
  contra el `AGENTS.md` y `ai-docs/` de su paquete (4.x), no contra lo que se sepa de la 3.x.
  - **La hora es el `Clock` de Effect** (`DateTime.nowAsDate`; en los tests, `TestClock` de
    `effect/testing`): no hay reloj propio, así un test fija una sola hora.
  - **El entorno es `Entorno`, no el `Config` de Effect**: lee `entorno()` en cada acceso y el schema
    sigue siendo el de `platform/config.ts` hasta R4.
  - **Una falla de la base es un defecto con el error original**, no un error tipado: el puente a
    Express la vuelve a tirar y `errorHandler` responde como siempre. Una restricción que es un
    resultado del dominio la atrapa el caso y la pasa a su error de `ERRORES`.
  - **`Notify` y `Anchor` son como `Audit`**: `Notify.fila`/`siGano` dan la consulta sin ejecutar
    para el `enLote`, y `Anchor` corre `anchorCommitmentEvent`, `reanclarDe` y
    `reconciliarAlLeer` de `domain/`. **`Storage` no existe todavía**: entra con el primer caso
    de Effect que guarde un archivo (`evidence`, E5), no antes.
  - **Un caso de Effect se corre con `correr`**, desde su router o desde una ruta Express que todavía
    no se mudó (la liberación de pago dispara así la encuesta): un solo `ManagedRuntime` con
    `capaDeProduccion` (`Db`, `Audit`, `Notify`, `Anchor`). Un test que llama al caso directo usa
    `correrCaso` o `errorDelCaso` (`test/helpers/caso.ts`). El canal del audit y el contexto de OTel cruzan la fibra porque Effect la
    retoma en el contexto async en que cedió: un caso que mande trabajo a una fibra o una cola
    compartida entre requests lo perdería (`tokens-de-agente.test.ts` lo fija). El usuario sigue
    llegando como argumento: `CurrentUser` lo provee `Autorizacion` a los handlers del HttpApi
    (E3), y el handler se lo pasa al caso que lo necesite.
- **Una columna nueva va a la migración y a `db/types.ts` en el mismo commit**:
  `test/esquema-contra-tipos.test.ts` los compara.
- **Escrituras que no dependen de una lectura intermedia van con `enLote`, no con `db.transaction()`**:
  sobre Turso, una transacción interactiva cuesta un viaje por sentencia más el COMMIT; `enLote` es un
  `batch`, un viaje y atómico. El audit va con `insertAuditLog` adentro del lote.
- **Una columna nueva de fecha o booleana se suma a `SqliteTypeCoercionPlugin`**; nada lo fuerza.
- **Kysely no genera ids ni timestamps**: cada insert pasa `createId()` y fechas, y cada update suma
  `updatedAt`.
- **Si tu `dev.db` es de antes de un cambio de esquema, borrala**: el runner registra por nombre de
  archivo. Con Turso vivo, toda corrección es una migración nueva (D-063).

**Deploy y observabilidad**

- **Render free duerme a los 15 min sin requests y mata también el deploy en curso** ("Timed Out"):
  no es el código (`specs/RUNBOOK-deploy.md` §2).
- **`app.listen()` va antes que `initAnchorPort()`**: el puerto HTTP no espera a Blockfrost, y el
  `AnchorPort` tarda unos segundos más en estar listo. Quien ancla lo pide con `await anchorPortListo()`;
  quien solo lee, con `await anchorPortParaLeer()`, que no espera los reintentos (D-075). `anchorPort()`
  tira hasta entonces y queda para los tests.
- **Un error de configuración del anclaje es `AnchorConfigError`** (`packages/cardano`): cualquier otro se
  toma como de la red y se reintenta en cada uso.
- **Todo paso del `startCommand` anuncia que empieza y que termina**, y `migrate` tiene techo de 120 s.
- **`--import` necesita `./`**: sin él se busca como paquete. Probá el comando literal del deploy.
- **Un cambio del `startCommand` en `render.yaml` llega en un deploy aparte**: el push dispara el
  autodeploy con el comando viejo del dashboard, y el sync del Blueprint otro con el nuevo. Si el
  código nuevo no arranca con el comando viejo, el primero falla sin bajar el servicio y el segundo
  queda live (pasó con `--require` → `--import`, `ERR_REQUIRE_ASYNC_MODULE`). Mirá
  `render deploys list` antes de dar el deploy por bueno.
- **Un solo hook de `import-in-the-middle`, registrado antes de cargar OTel y Sentry**: Sentry va con
  `registerEsmLoaderHooks: false` y se importa después de que el loader confirmó qué envolver. Si se
  carga antes, su `node:http` queda sin instrumentar (sin `http.client.request.duration`). Es el de
  `register-hooks.mjs`, en el mismo hilo: el de `module.register` corre en un worker y el arranque
  gasta cerca del doble de CPU. Se registra una vez por proceso: un test que reevalúa
  `instrumentation.ts` lo mockea.
- **Sentry arranca sin sus integraciones de rendimiento** (`defaultIntegrations`): los spans son de
  OTel. Una librería que haya que instrumentar se suma en OTel, no ahí.
- **`@simplewebauthn/server` y `platform/mcp.ts` se importan al usarlos**: un `import` estático de
  cualquiera de los dos los devuelve al arranque.
- **`envVars` de Render es un solo balde para build y start**: `NODE_ENV` va inline en el comando
  (`test/render-config.test.ts`).
- **Sentry v10 registra sus propios globals de OTel**: `skipOpenTelemetrySetup: true`, o los traces
  se pierden sin error. Con eso nadie instala su `SentryContextManager`: lo pone `initSentry`, o
  todos los eventos salen con la request de la primera.
- **Express se instrumenta con `instrumentation-express` y el parche de Sentry, nunca además con
  `instrumentation-router`**: Express 5 corre sobre `router`, así que cada middleware salía dos
  veces, nombrado `layerHandlePatched` (el wrapper de Sentry), y el request pasaba los 10 listeners
  de `close` (`MaxListenersExceededWarning`, 11 por request autenticado; sin `router`, 8). `express`
  es la que pone `http.route` en el span raíz. Un middleware sin nombre sale `<anonymous>` en Tempo:
  `test/nombres-de-middleware.test.ts`.
- **Sin `diag.setLogger` un exporter OTLP que falla no dice nada, y con él dice solo el nombre del
  error**: el SDK lo convierte en ``new Error(`… (error ${error})`)``. El detalle (código, dirección y
  puerto de cada intento de un `AggregateError`) lo escribe `conDetalleDeFallas` como
  `[otel] falló el envío de …`.
- **Render no sale por IPv6, y Node le da 250 ms a cada intento de conexión**: a un host con las dos
  familias (Grafana) solo conecta el IPv4, y durante el arranque ese plazo vencía (`ETIMEDOUT` +
  `ENETUNREACH`). `instrumentation.ts` lo sube a 2 s para todo el proceso
  (`PLAZO_POR_INTENTO_DE_CONEXION_MS`).
- **El wizard OTLP de Grafana da el header sin `Authorization=Basic%20`**: hay que anteponérselo.
- **Detrás de Render, `TRUST_PROXY_HOPS=1`**: con 0 todos comparten balde, con `true` se falsifica
  (D-045).
- **Contra R2, `S3_REGION=auto` y `S3_FORCE_PATH_STYLE=false`**: los defaults son de MinIO.
- **Dos seeds, el mismo mundo** (`db/demo.ts`), **salvo la encuesta NPS del e2e**, que planta solo el
  local (`sembrarEncuestaPendiente`): en producción sumaría una respuesta al NPS del piloto. `db:seed` es el local, con las passwords del repo,
  ignora `SEED_*` y no corre fuera de un SQLite en disco; `db:seed:produccion` exige
  `SEED_ADMIN_PASSWORD`/`SEED_DEMO_PASSWORD` y nunca las imprime (D-047). Los dos reescriben el
  `Account.password`. Mainnet no lleva demo: `db:seed:admin` siembra solo el admin, con
  `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` (D-106).
- **El puerto sale de `PORT` en `apps/api/.env`.**
- **El entorno se lee con `entorno()` (`platform/config.ts`), nunca con `process.env.X`**: una
  variable nueva va al schema con su parseo y su default, y a `render.yaml`. `entorno()` lee el
  `process.env` del momento: se llama donde se usa (al importar o por llamada), no se guarda en un
  módulo aparte. Ninguna variable tira ahí: lo que frena el arranque lo decide quien la usa, y lo mal
  formado sale en el log de arranque (`avisosDelEntorno`).

## Tests

Vitest + supertest contra una SQLite propia que `test/global-setup.ts` crea con las migraciones
reales y el mismo runner de producción. Nunca contra `.data/dev.db`.

**Los archivos comparten el proceso** (importar la app tarda más que los tests de un archivo), y
`test/setup-db.ts` deja la base, los uploads y el entorno como al principio antes de cada uno. Un archivo
con `vi.mock`, `vi.doMock` o `vi.resetModules` corre aislado solo: lo separa `vitest.config.mts`. Si un
test pasa solo y falla en la suite, hereda estado de módulo de otro archivo:
`pnpm exec vitest run --sequence.shuffle.files --sequence.seed=<n>` repite un orden.

**Un test que necesita un servidor usa `escuchar(app)`** (`test/helpers/escuchar.ts`), nunca
`app.listen(0)`: en macOS ese puerto puede ser de otro programa, que contesta 401 o 404 al azar.
`request(app)` ya lo hace.

**Una carrera se prueba con `compuerta`** (`test/helpers/compuerta.ts`), que frena la primera
consulta a una tabla hasta que el test la suelta. Con `Promise.all` el intercalado casi nunca se da
en local, y el test queda verde sin haber probado nada.

## Comandos

```bash
pnpm --filter @plataforma/api dev            # solo la API; antes migra la base si es local
pnpm --filter @plataforma/api db:migrate     # aplica las migraciones pendientes
pnpm --filter @plataforma/api db:seed        # datos demo en la base local (passwords del repo)
pnpm --filter @plataforma/api db:seed:produccion  # la demo desplegada: RUNBOOK §1.3
pnpm --filter @plataforma/api db:seed:admin  # mainnet: solo el admin (RUNBOOK-mainnet-cutover §1.8)
pnpm --filter @plataforma/api test:s3        # storage contra MinIO; abre y cierra Docker solo — NO corre en CI
pnpm --filter @plataforma/api docs:api       # regenera la colección Postman de api-docs/; una ruta nueva pide esta y la de abajo
pnpm --filter @plataforma/api docs:openapi   # regenera el OpenAPI de api-docs/ (el de evidencia-m3 no se toca: D-103); tras tocar shared/src/http-api, `pnpm --filter @plataforma/shared build` antes: tsx lee su dist
```

Una migración nueva se escribe a mano en `migrations/*.sql`, con `--> statement-breakpoint` entre
statements. No hay `db:generate` ni `db:studio` (D-049).
