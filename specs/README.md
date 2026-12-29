# specs/ — el mapa del desarrollo

Qué hay que entregar, en qué estado está, y en qué orden se construye. **Estado medido, no
estimado**: cada número de acá salió de un `grep` o de una suite, no de una impresión.

- Las **obligaciones** están en `docs/` (inmutable) y mapeadas en [`entregables.md`](entregables.md).
- Lo que **falló** en tests, pruebas y CI, en [`FALLAS-de-tests-y-ci.md`](FALLAS-de-tests-y-ci.md).
- Las **restricciones vigentes**, en [`../DECISIONS.md`](../DECISIONS.md).
- El **cómo se trabaja**, en [`../CLAUDE.md`](../CLAUDE.md).
- El **argumento largo** de decisiones pasadas, en [`archive/`](archive/).

> **Lo que falta de todo el proyecto está en [`CLAUDE.md`](../CLAUDE.md) §Pendiente, y lo entregado desde
> diciembre, en [`ROADMAP.md`](../ROADMAP.md)** (dueño, 2026-12-28). Las tablas de pendientes de acá abajo quedan
> como historia: §Lo prioritario, §En paralelo, §Fuera de alcance y §Antes de mainnet.

## Lo prioritario: Effect + Better Auth, y el MCP (dueño, 2026-12-03)

> **No se actualiza desde el 2026-12-04.** Queda como historia.

**Son los dos frentes que más importan.** Esta tabla tiene solo eso: lo hecho en una línea por
frente y lo que falta paso por paso. **▶ ya** quiere decir que arranca hoy, en paralelo con los
demás ▶: son siete y no se pisan. El detalle de cada paso está en su fuente, y la lista completa de
lo que corre en paralelo, también fuera de estos dos frentes, en §En paralelo, desde el 2026-12-03.

| Frente | Paso | Qué | Depende de | Quién | Estado |
|---|---|---|---|---|---|
| **Effect + Better Auth** | — | **Hecho:** B0 (spike, [`SPEC-801`](SPEC-801-b0-el-spike-de-better-auth.md)), B1 (la costura `sesionDesde`), B2 + B3 (Better Auth detrás de la costura, la credencial en `Account`, migración `0017`, D-109), E1a (`Entorno`, `Db`, `Audit`, `CurrentUser` y `ERRORES`, con su capa de test) | — | — | ✅ 2026-12-02/03 |
| | BA1 | **Revisar D-109 línea por línea.** Está escrita como propuesta y espera esa revisión (🟡, la sesión 🔴) | — | dueño | **▶ ya** |
| | BA2 | **Borrar `JWT_SECRET`** de `propnexus-api` y `propnexus-api-mainnet`, en otra sesión que la de B2 (`SPEC-801` §Cómo sale, paso 5). En el código y en los Blueprints ya no está; en el dashboard de Render, sin verificar | — | dueño | **▶ ya** |
| | E2 | **El piloto:** `modules/dossier/casos.ts` de `Result` a `Effect.gen` y los tres números de la regla de salida (líneas, tiempo de la suite, arranque). **Es el gate de todo lo que sigue en Effect**: si el dueño dice que no, Effect queda solo adentro y el frente termina acá. **Hecho 2026-12-04, los números en [`PLAN-2026-12-01`](PLAN-2026-12-01-stack-nuevo.md) §R2:** `casos.ts` 356 → 384 líneas, la suite sin diferencia medible bajo carga (~+8 % de CPU estimado), el arranque +0,35–0,43 s de CPU por cargar `effect`. **Gate aprobado por el dueño el 2026-12-04:** el costo es marginal y se paga; Effect y HttpApi siguen | E1a ✅ | agente; el gate, el dueño | ✅ 2026-12-04 |
| | R0.2-3 | **El rewrite del static site y el arranque de HttpApi en Render free.** Decide si la sesión de Better Auth pasa a cookie de primera parte o sigue por `bearer`, y si R4 se queda sin CORS | — | el dueño crea dos servicios de prueba; el agente, el script | **▶ ya** |
| | R0.6 | **Vite+ y TS 7 con `@effect/tsgo`**, medidos en una rama que no se mergea: el chequeo de Effect en el build | — | agente | **▶ ya** |
| | E1b | `Anchor` y `Notify` como servicios; los `casos.ts` de `disputas`, `encuestas`, `metricas` y `notificaciones` en Effect. **Hecho 2026-12-04:** `dossier` usa los dos servicios nuevos, la liberación de pago corre la encuesta con `correr`, y con el último caso fuera de `Result` se borraron `Result`/`ok`/`err` de `shared` y `valor` de la API. **`Storage` no entra todavía**: ningún caso de Effect guarda archivos hasta `evidence` (E5), y un servicio sin quien lo use es infraestructura para un problema futuro | E2 ✅ | agente | ✅ 2026-12-04 |
| | E3 | **El HttpApi delante de Express:** `makeHandler` + `FindMyWay` (anexo de [`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md)), el middleware de seguridad sobre `CurrentUser` con la regla como anotación, los errores con la forma de hoy, `maxFileSize`, el cliente fino de la web (D2), `openapi-freshness` comparando semántica y `ERRORES` a `shared` por una subruta propia. **Hecho 2026-12-04 ([`SPEC-802`](SPEC-802-e3-el-httpapi-delante-de-express.md)):** `GET /notary/dossiers/:id` lo sirve el HttpApi, con la `MATRIZ` intacta y los cuerpos de error de oRPC literales; `maxFileSize` espera al primer endpoint con archivo (E5) | E2 ✅ | agente | ✅ 2026-12-04 |
| | E4 | **Los módulos sin estado, un agente por módulo:** `dossier`, `disputas`, `encuestas`, `metricas`, `notificaciones` y `audit` (grupo en `shared`, handlers de una línea, la ruta vieja borrada, `port.ts` por el cliente fino). **En curso ([`SPEC-803`](SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md)):** las cinco lecturas de `dossier` ✅ 2026-12-04 y sus tres mutaciones ✅ 2026-12-04 (el HttpApi pasó delante de `express.json()`); faltan el PDF y el link público, y los otros cinco módulos | E1b ✅, E3 ✅ | agente, en serie | **▶ en curso** |
| | BA3 | **`profile`·`user`·`auth` en HttpApi:** los paths de M2-D5 se quedan y delegan en Better Auth | E3 | agente | en paralelo con E4 |
| | E5 | **Los módulos con estado:** `unit`·`invitation`·`contract`·`payment`, `evidence`, `stage` y `project` | E4 | agentes | — |
| | BA4 | **La sesión de la web en una cookie de primera parte**, fuera de `localStorage`; sigue a [`SPEC-606`](SPEC-606-la-sesion-por-pestana.md). Solo si R0.2 confirma el rewrite; si no, sigue por header | R0.2, R4 | agente; revisión del dueño (🔴) | — |
| | R4 | **La API sin Express:** HttpApi sobre el servidor de Effect, helmet como middleware, `@effect/opentelemetry`, el entorno en el `Config` de Effect y el rewrite en los dos Blueprints | E5, R0.2 | agente; deploy con backup, el dueño | — |
| **MCP** | — | **Hecho** ([`SPEC-701`](SPEC-701-el-mcp-de-la-app.md)): R0 (D-107), R2 (una clase por ruta), R3 = P1 (`Idempotency-Key` en las altas), R4 (cuota de anclajes en el alta), R5 = P4 (tokens `pnx_` sobre `apiKey`, con el canal en el audit), R6 (`paraAgente`), P0 (el SDK oficial), P2 (el catálogo: 57 tools como dato) y P3 (`/mcp` en Express, apagado por `MCP_HABILITADO`: 39 tools para un developer con escritura) | — | — | ✅ 2026-12-01/04 |
| | LEX | **El texto legal (D-107):** lo que acepta el developer al emitir el token (responde por lo que su agente le manda a su proveedor de LLM) y la parte de la política de privacidad que lo cubre. **Borrador hecho 2026-12-04:** [`LEX-2026-12-04`](LEX-2026-12-04-texto-legal-del-mcp.md), en es-AR y en-US, con diez preguntas para el abogado. No hay política de privacidad de la que sea sección: hay que escribirla | — | abogado | **espera al abogado** |
| | P6 | *(Opcional)* el buyer de solo lectura: sus `GET` como tools (sumar `buyer` a `ROLES_DE_V1`) | P3 ✅ | agente | en paralelo con P5 |
| | P5 | **v1 verificada (R8):** el guion de `SPEC-701` §Verificación con Claude Code, en local con `ANCHOR_MODE=real` y `MCP_HABILITADO=true` contra Preprod (D7). **Corrido el 2026-12-04 ([`SPEC-701`](SPEC-701-el-mcp-de-la-app.md) §P5):** verde todo menos la cadena: proyecto, 3 unidades a `12000000`, invitación, audit `canal = agente`, idempotencia, cuota (429), alcance y token revocado (401). **Los 10 anclajes quedaron `Failed`: la `BLOCKFROST_API_KEY` es inválida** (Blockfrost: 403), la local y **la de `propnexus-api` en Render, que no ancla en Preprod desde por lo menos el 2026-11-30**. **Repetido el mismo día con Koios, sin clave (D-111): 10 de 10 `Confirmed` con TXID** | P3 ✅ | agente | ✅ 2026-12-04, en local |
| | ON | **El MCP en mainnet:** `MCP_HABILITADO=true` en `render.mainnet.yaml`, con una decisión escrita (invariante 6 de `SPEC-701`) | P5, LEX revisado | dueño | — |
| | Después | El `McpServer` de `effect/ai` en vez del SDK, y las tools llamando adentro del proceso en vez de por loopback | R4 | — | se revisa con R4 |
| | Fuera | OAuth para claude.ai y ChatGPT (`SPEC-702`), las otras `ancla` (con confirmación humana), otros roles y archivos por MCP | decisión del dueño | — | fuera de v1 |

**El camino crítico de cada frente:** en Effect, **E2 ✅ → gate ✅ → E3 ✅ → E4 → E5 → R4**; en el MCP,
**P3 → P5 → encenderlo en mainnet**, con el texto legal en paralelo. Los dos se tocan una sola vez,
en R4, y el MCP no espera a ninguno de Effect: las tools llaman por loopback.

## Mandato

Entregar **Milestone 3 — Core Backend, Smart-Contract Development & Integration**: el backlog
completo de `M2-D5`, corriendo de punta a punta en pre-producción pública, con anclaje real en
Preprod y verificable por cualquier tercero vía TXID.

## Alcance

| | |
|---|---|
| Red | **Preprod** (D-013) |
| Entorno | Pre-producción pública |
| Datos | Semilla + piloto con 3 participantes |
| Contratos | Escritos, testeados, desplegados en testnet |
| Custodia de valor | **Ninguna** (D-021) |

**M3 está aprobado** (dueño, 2026-10-30). Lo que sigue es el piloto en mainnet: un proyecto real,
sus 10 etapas y su evidencia, en un entorno aparte que no toca este (`render.mainnet.yaml`, D-013,
D-106). Lo que le falta está en §Antes de mainnet.

## Qué controlamos y qué no

- **Controlamos:** el código, el deploy, la red Preprod (faucet libre), el alcance de cada rebanada.
- **No controlamos:** disponibilidad de Blockfrost, tiempos de confirmación, adopción de wallets
  CIP-30 por profesionales, y la **disponibilidad de los 3 pilotos** que el SOM exige.
- **Consecuencia (principio 8):** "listo" es *listo para activar* — lo que depende de terceros queda
  detrás de configuración, activable en días.
- **La relación con los pilotos ya existe desde M1:** `M1-D3-PilotPlan.pdf` trae cartas de
  conformidad de un notario y dos developers, con timeline y métricas. Hay que releerlo antes de
  planificar la validación; probablemente ya conteste parte del criterio 4. Lo nuestro es
  **recontactarlos temprano**, no en la última rebanada.

## "Listo" — los 16 criterios del SOM

| # | Criterio | Evidencia | Estado |
|---|---|---|---|
| 1 | Los contratos compilan | `aiken check` verde en CI; `plutus.json` al día | ✅ |
| — | Output 1: state machine "with... timeouts, and fallback branches" | Ninguno de los dos existe en el validador ni lo pide `docs/` (D-089): se releen como robustez del pipeline de anclaje —`Pending`/`Failed`/reconciliación/retry-anchor, todo ya construido y testeado— en vez de agregar deadline o estado de cancelación a un contrato ya hasheado | ✅ [`DECISIONS.md` D-089](../DECISIONS.md) |
| 2 | Unit tests **≥95% coverage** | Cobertura de líneas ≥95% en **toda la app** (relectura del dueño, 2026-09-21: separar una parte es artificial) | ✅ Las cuatro partes TypeScript en 100% en las cuatro métricas: `shared` y `cardano` desde [`SPEC-017`](archive/SPEC-017-cobertura-95-en-toda-la-app.md), `apps/api` desde [`SPEC-018`](archive/SPEC-018-cobertura-de-apps-api.md) (2026-09-23), `apps/web` desde [`SPEC-019`](archive/SPEC-019-cobertura-de-apps-web.md) (2026-09-24, con CI corriendo `test:coverage` con umbral en las cuatro). Antes esta fila daba ✅ leyendo el criterio solo sobre los contratos — esta vez es sobre toda la app. **Desde el 2026-10-22 el umbral es 100 en las cuatro** (`cardano` estaba en 95 y `apps/api` en 99) **y no queda ningún `v8 ignore`**: los 65 se probaron o se sacaron como ramas muertas |
| 3 | **≥8 stages** con signers/percentages configurables | `DEFAULT_STAGE_CATALOG` (10 etapas, `packages/shared`, captura 34C) | ✅ Sin código pendiente ([`DECISIONS.md` D-090/D-091/D-092](../DECISIONS.md)): "percentages" es el avance derivado (`completadas/total`, D-091) — ningún entregable de M2/M3 pide un peso por stage, y `progressPercentage` (que sí lo era) se borró en `M3-1.1`. "Signers" ya existe con otra forma: D-020 fija determinísticamente qué rol autoriza cada transición (D-092) — ningún entregable pide que sea configurable por proyecto. `torre-a` tiene 10 stages reales, no 8; la ruta que hubiera aceptado un campo suelto (`POST /projects/:id/stages`) se borró el 2026-09-08 (CRUD genérico sin caller, ver `apps/api/CLAUDE.md`) |
| 4 | **3 pilotos** confirman | Carta firmada | ✅ Confirmado por el dueño el 2026-09-22 (recontacto de los 3 pilotos). La carta de confirmación de M3 existe y ya fue enviada (equipo, 2026-10-05). No va al repo: `evidencia-m3/README.md` solo la menciona en el ítem 1 de *Evidence*, que es donde la pide el SOM |
| 5 | Endpoints documentados | OpenAPI | ✅ [`specs/evidencia-m3/2-api/openapi/propnexus.openapi.json`](evidencia-m3/2-api/openapi/propnexus.openapi.json) (OpenAPI 3.1, `pnpm --filter @plataforma/api docs:openapi`) — 85 operaciones, 26 con su schema Zod real de body/query (los 23 que hasta el 2026-09-08 vivían inline se movieron a `packages/shared` para poder introspectarlos); el resto queda con método+path+auth. `test/openapi-freshness.test.ts` lo mantiene sincronizado. **Cerrado del todo el 2026-09-09** ([`PLAN-2026-09-08-documentar-api-completa.md`](archive/PLAN-2026-09-08-documentar-api-completa.md)): las respuestas también tienen su schema — 76/85 rutas (las 9 restantes son legítimamente sin cuerpo JSON: `204 No Content` o archivo binario). También sigue existiendo [`specs/evidencia-m3/2-api/postman/propnexus.postman_collection.json`](evidencia-m3/2-api/postman/propnexus.postman_collection.json) (85 rutas, con 7 bodies de ejemplo del camino feliz), que no reemplaza esto sino que sirve para probar a mano contra una instancia corriendo |
| 6 | Proof objects validados | El SOM pide literal "hash + timestamp + signer": `GET /evidence/:bundleId/proof/:fileHash` ahora devuelve `signerUserId`/`txid`/`timestamp` (regla 17: null hasta `Confirmed`), `test/evidence-anchor.test.ts`. Los patrones P1–P10 de M2-D4 §8.1 (UI), auditados test por test el 2026-09-10: P1 `VerificationBadge.test.tsx`, P2 `HashChip.test.tsx`, P3/P4/P5/P7/P9/P10 en `components/domain/patterns.test.tsx` (cada uno con el caso "sin TXID no hay señal de prueba"), P6 `AuditEventCard` en `components/domain/cards.test.tsx`. P8 (Dossier) no tiene componente propio para testear: compone P1+P2 a nivel dossier y por artefacto en `investor.unit.$unitId.dossier.tsx` y `notary.dossier.$dossierId.tsx` — verificado leyendo las dos rutas, ninguna dibuja el chip fuera del guard de su prop. 10/10 | ✅ |
| 7 | **Rechaza evidencia sin firmar** | Test de rechazo. Definido en D-028/D-084/D-086 | ✅ Evidencia declarada `authoritative` sin `issuingAuthority` se rechaza al subirla y al editarla (400 `EVIDENCE_UNATTRIBUTED`, `test/evidence-upload.test.ts`, desde el 2026-10-05) y no completa el stage (409 `STAGE_EVIDENCE_UNATTRIBUTED`, `test/stage-transitions.test.ts`). En inglés, en [`evidencia-m3/reading-of-the-som.md`](evidencia-m3/reading-of-the-som.md) §5 |
| 8 | Flujos de UI end-to-end en pre-prod | Test IDs de M2-D5 verdes + walkthrough | ✅ Cerrado el 2026-09-10 con la prueba de volumen (`specs/REPORTE-2026-09-10-prueba-de-volumen.md`): 30/30 etapas `Completed`, 180/180 eventos on-chain `Confirmed`, las 4 aristas de la FSM ejercitadas por click real en el navegador en 3 proyectos nuevos. La prueba **es** la evidencia — esta fila estaba desactualizada, no el código. El "walkthrough" grabado (video) es el criterio 13, distinto, y sigue abierto |
| 9 | Mediana **reserva → escrow < 12 min** | Telemetría + capturas | ✅ **0.33 min sobre 6 compras reales en Preprod** (2026-09-28: las 5 de [`PLAN-2026-09-21-muestras-reserva-escrow.md`](archive/PLAN-2026-09-21-muestras-reserva-escrow.md) + la del 2026-09-11), cada TXID verificado por Koios — evidencia en [`evidencia-m3/3-preprod/reservation-to-escrow-report.md`](evidencia-m3/3-preprod/reservation-to-escrow-report.md). Esa muestra del 2026-09-11 hoy mide **0.44 min** con la fórmula de SPEC-214; el 2.76 de abajo es la fórmula vieja. Historia: muestra real corrida el 2026-09-11 contra Preprod: developer invita → investor acepta (`POST /investor/invitations/:id/accept`) desde el navegador, TXID verificado independiente por Koios (`tx_status`, 9 confirmaciones). `GET /audit-logs/telemetry/reservation-to-escrow` (tras reconciliar) dio **2.76 min**, sampleSize 1, contra el `< 12 min` pedido. Hallazgo del ejercicio, cerrado el mismo día: el estado quedó `Pending` en la base varios minutos después de confirmar on-chain porque nada disparó `reconciliarAnclajes()` — ni un poll en background (a propósito, D-077) ni la UI del investor lo hicieron solos; hubo que pegarle al endpoint a mano para que reconciliara. `investor.unit.$unitId.index.tsx` ahora pollea `GET /units/:id/news` cada 10s mientras quede algo `Pending` (incluso con la pestaña en background), verificado en vivo local: 9 pedidos en 35s en `Pending`, 0 en los 65s siguientes a `Confirmed`. **[`SPEC-214`](archive/SPEC-214-telemetria-con-blocktimestamp.md) (2026-09-18) hizo defendible ese número sin republicarlo**: el endpoint medía `updatedAt - createdAt`, que suma la latencia de cadena real MÁS el tiempo de lectura de arriba — exactamente el hueco que este mismo criterio encontró. Ahora mide `blockTimestamp - createdAt` (con `updatedAt` como respaldo para filas viejas sin `blockTimestamp` hasta la migración `0016` del 2026-12-02, que no deja confirmar sin bloque y no encontró ninguna fila así; desde ahí `withBlockTimestampCount` es igual a `sampleSize`). La muestra real de 2.76 min sigue siendo la evidencia citada arriba, con su fórmula vieja — no se re-corrió contra producción; **las dos lecturas miden cosas distintas y ninguna reemplaza a la otra en silencio** |
| 10 | Audit logs persistidos | Ledger append-only paginable (M2-D4 P6) | ✅ tabla append-only + superficie `apps/web/src/routes/developer.audit-log.tsx` (M2-D5 filas 49-50, test IDs `DEV-AUDIT-LIST-001`/`DEV-AUDIT-FILTER-002`/`DEV-AUDIT-VERIFY-001`) — esta fila estaba desactualizada, no el código |
| 11 | **Sin hallazgos P1** de seguridad | Reporte de security review | ✅ [`SECURITY-REVIEW-2026-09.md`](SECURITY-REVIEW-2026-09.md) — 3 P1 cerrados, análisis estático (Semgrep) en CI, `pnpm audit` en CI en cada corrida (job `audit`, gate en crítico + reporte completo no bloqueante), 0 P1 abiertos |
| 12 | Pre-prod en **URL pública** | La URL, viva | ✅ `propnexus-web.onrender.com` + `propnexus-api.onrender.com`, las dos vivas |
| 13 | **Video walkthrough** | El video | ✅ Cerrado el 2026-10-01: [`evidencia-m3/3-preprod/walkthrough-video.mp4`](evidencia-m3/3-preprod/walkthrough-video.mp4), ~16 min narrado en inglés, con su `.srt` — guion en [`GUION-2026-09-21-video-walkthrough.md`](archive/GUION-2026-09-21-video-walkthrough.md) |
| 14 | **Runbook** deploy / rollback | [`RUNBOOK-deploy.md`](RUNBOOK-deploy.md) | ✅ Runbook cerrado. La evidencia de M5 también pide "monitoring screenshots": Sentry (errores) + OTel→Grafana Cloud (traces/métricas) + PostHog (web analytics, sin PII) instrumentados en código (`apps/api/src/instrumentation.ts`, `apps/web/src/lib/observability.ts`), **encendidas y verificadas en producción el 2026-09-08**: traces reales de `propnexus-api` confirmados en Tempo (datasource `grafanacloud-giantmountain1601-traces`), cuenta y token de Grafana Cloud creados. **Screenshot formal capturado el 2026-09-11**, en vivo contra los tres tableros de producción: [`specs/EVIDENCIA-2026-09-11-monitoring-screenshots.md`](EVIDENCIA-2026-09-11-monitoring-screenshots.md) |
| 15 | Lista de **TXIDs** de prueba | Publicada y resoluble en un explorador | ✅ **Lista formal publicada el 2026-09-11**: [`specs/EVIDENCIA-2026-09-11-lista-formal-de-txids.md`](EVIDENCIA-2026-09-11-lista-formal-de-txids.md) + [CSV](evidencia-m3/3-preprod/txids-volume-test-2026-09-10.csv), las 180 TXIDs de la prueba de volumen, cada una re-verificada contra Koios el mismo día de la publicación (180/180 confirmadas, 3065–3761 confirmaciones). Antecedentes previos, ya cubiertos por esa muestra más completa: anclaje desde la instancia desplegada el 2026-09-03 (metadata `52a2aa42…f2f7aaf406`, state-thread `21bae8cb…c294970`/`b28eb6cf…36a0dbe`) y evidencia real subida vía Chrome el 2026-09-08 (`ae521653fd9ba003160a9f48a2dfc9a799ee5b3936cbe5fcb8ba6654a793bb8d`) |
| 16 | README marca carpetas públicas vs privadas | En `README.md` | ✅ |

## Lo que sigue

### En paralelo, desde el 2026-12-03

**Medido sobre `0b1109c`, con CI en verde.** Los carriles M y A están cerrados salvo P5, y mainnet
corre el piloto desde el 2026-10-31 (§Antes de mainnet). Lo que queda abierto y ya decidido son
**nueve caminos que no comparten archivos, migraciones ni decisiones pendientes**: se pueden tomar
todos a la vez, uno por persona o agente, cada uno en su worktree (`PLAN-2026-12-02` §7). **Ninguno
pide migración.** Los que tocan `apps/api/src/app.ts`, `platform/config.ts` o los Blueprints solo
agregan, y hacen rebase antes del push (`PLAN-2026-12-02` §5).

| # | Camino | Fuente | Quién | Toca | Hecho cuando | Destraba |
|---|---|---|---|---|---|---|
| 1 | **P3 ✅ (2026-12-04) → P6 → P5: el MCP, verificado.** P3 está hecho (`SPEC-701` §P3). P5 corrió el 2026-12-04 (`SPEC-701` §P5), verde salvo los anclajes: espera una `BLOCKFROST_API_KEY` válida en `apps/api/.env`. Queda P6 (el buyer de solo lectura, opcional) | [`SPEC-701`](SPEC-701-el-mcp-de-la-app.md) §R7 y §Verificación · `PLAN-2026-12-02` carril P | agente; P5, una persona con Claude Code y el `.env` real | `apps/api` (el montaje y `config.ts`), los dos Blueprints · 🟡 | P3: `curl` a `/mcp` con un `pnx_` de developer lista sus tools y ninguna `nunca`. P5: el guion entero en verde y el audit con `canal = agente` | el MCP en mainnet, junto con el camino 8 |
| 2 | **E2: el piloto de Effect y su gate.** `modules/dossier/casos.ts` de `Result` a `Effect.gen` sobre los servicios de E1a, y los tres números de la regla de salida: líneas antes y después, tiempo de la suite y arranque | `PLAN-2026-12-02` carril E · [`PLAN-2026-12-01`](PLAN-2026-12-01-stack-nuevo.md) §R2 | agente; el gate, el dueño | `apps/api/src/modules/dossier/` · 🟡 | arnés intacto y los tres números escritos para el dueño — **✅ 2026-12-04, gate aprobado el mismo día** | E1b, E3 y E4: el resto del carril E |
| 3 | **R0.6: Vite+ y TS 7, medidos.** En una rama que no se mergea: Vite+ (Oxlint, Oxfmt, Vitest 5) con coverage v8 al 100 en las cuatro partes y una sola copia de Vitest (`pnpm why vitest`), y TS 7 con `@effect/tsgo` sobre el repo entero. Las respuestas, en una spec nueva de la serie `8xx` | `PLAN-2026-12-01` §R0, ítem 6 · [`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md) §Lo que queda de R0 | agente | de `main`, solo la spec nueva | la spec dice con números si R1 puede arrancar y qué se rompe | R1, y por él R6 |
| 4 | **R0.8: dónde vive Postgres.** Candidatos gratuitos en `us-west-2`, sin vencimiento y compatibles con D-040, leídos de su documentación con fecha (incluido si el Postgres gratuito de Render sigue venciendo a los 30 días) | `PLAN-2026-12-01` §R0, ítem 8 | agente; una cuenta de prueba, si hace falta, el dueño | solo la spec | una tabla de candidatos con región, límites y vencimiento | R7, cuando el dueño lo apruebe |
| 5 | **R0.2 + R0.3: el rewrite y el arranque, en Render.** El dueño crea dos servicios de prueba en Render free (un static site y un servicio Node con el spike de `SPEC-800`); el agente deja listo el script que mide `POST` y `PATCH` con JSON, `Cookie` y `Set-Cookie`, `Authorization`, un 4xx con su JSON, un multipart de 200 MB, el corte con la API dormida y si llega `X-Forwarded-For` (D-045) | `PLAN-2026-12-01` §R0, ítems 2 y 3 · `SPEC-800` §Lo que queda de R0 | el dueño (los servicios); agente (el script y la lectura) | nada de `main`; los servicios se borran al terminar | los números, en `SPEC-800` | las decisiones 6 (cookie o `bearer`, y con eso `SPEC-606`) y 7 (la subida) del plan, y R4 |
| 6 | **Koios como segunda fuente: la medición.** Que el provider de Koios que trae Lucid evalúe bien Plutus V3: `yaci.test.ts` con ese provider, como dice el ítem 8 de §Antes de mainnet; si yaci no sirve una API de Koios, contra Preprod. No toca producción | §Antes de mainnet, ítem 8 · D-005 | agente | `packages/cardano`, solo tests · 🟡 | se sabe si el anclaje anda con Koios. El paso siguiente (Koios como respaldo de `confirmedAt`) lo decide el dueño | dejar de depender de una sola empresa |
| 7 | **`SPEC-112`: la pasada manual con VoiceOver**, con el checklist de su §5. Cada hallazgo sale a una spec propia, como salieron `113` y `114` | [`SPEC-112`](SPEC-112-pasada-de-accesibilidad-con-voiceover.md) §5 | una persona con VoiceOver | nada; los hallazgos, a specs nuevas | el checklist recorrido y el registro escrito | cerrar la única spec de pulido abierta |
| 8 | **El texto legal del MCP (D-107).** Borrador hecho el 2026-12-04 ([`LEX-2026-12-04`](LEX-2026-12-04-texto-legal-del-mcp.md)); falta el abogado. Un borrador de lo que el developer acepta al emitir el token (responde por lo que su agente le manda a su proveedor de LLM) y de la parte de la política de privacidad que lo cubre, para que lo revise un abogado | D-107 · `SPEC-701` §Decisiones que pide, 5 | agente (el borrador); el abogado | un `.md` en `specs/` | el abogado devolvió el texto revisado | encender `/mcp` en mainnet (invariante 6 de `SPEC-701`), junto con el camino 1 |
| 9 | **`SPEC-222`: la PWA.** Su condición (después de entregar M3) se cumplió el 2026-10-30. La rama `spec-222-pwa` está 179 commits atrás de `main`, con 6 propios: rebase, `pnpm verify`, e2e y merge | [`SPEC-222`](SPEC-222-la-pwa-que-d-065-decidio.md) · Fase 1, ítem 9 | agente, **cuando el dueño diga que sí**: revertir el commit no desinstala un service worker | `apps/web` (manifest, íconos, service worker) | la PWA se instala desde producción y nunca cachea la API | — |

**Lo que no está en la lista, y qué espera:**

| Qué | Espera a |
|---|---|
| E5 | E4 (E3 está hecho desde el 2026-12-04) |
| R1 (pnpm 11, Node 26, TS 7, Vite+) y R6 (React Aria, TanStack Form, Paraglide) | R0.6 (camino 3); R6, además, a R1 |
| R4 (la API sin Express) | R3 (que es E3 + E4) y R0.2 (camino 5) |
| R7 (Postgres) | R0.8 (camino 4) y su propia aprobación; R5 ya está (B2) |
| `SPEC-702` (OAuth para claude.ai y ChatGPT) | una decisión del dueño: D-107 la dejó afuera |
| Sacar PostHog | que Catalyst acepte M4: la evidencia de mainnet (`evidencia-m4-fuentes/2-mainnet`) también lo muestra |
| `SPEC-605`, `SPEC-606`, `SPEC-020` | sus disparadores o una decisión del dueño (`606`, además, el camino 5) |

### Primero: CI como filtro y deploy cerrado (dueño, 2026-10-06)

**Va antes que A0.2.** Hoy el filtro es el `verify:all` local antes de cada commit (4:12 medidos) y
CI repite casi todo después (5:16). Pero Render no mira CI: los dos servicios estaban en
`autoDeployTrigger: commit`, y **los 6 commits de SPEC-614 del 2026-10-06 se desplegaron con CI en
rojo** (era el audit, no el código, pero el freno no existía). El objetivo:

- **Ningún deploy con CI en rojo**, bajo ningún concepto.
- **Camino crítico de CI de 5:16 a ~2:45.**
- **Pre-commit local de 4:12 a ~1 min**, y el e2e local corriendo en paralelo con CI.
- **La evidencia (video) fuera del camino de cada commit.**

#### Los fundamentos

| Qué | Por qué |
|---|---|
| **`autoDeployTrigger: checksPass`** en `propnexus-api` y `propnexus-web` | Leído en la doc de Render (2026-10-06): espera **todos** los checks del commit; despliega si cada uno termina en `success`, `neutral` o `skipped`, y **no despliega si alguno falla o si no encuentra ninguno**. Cierra por defecto. Un commit cancelado por `cancel-in-progress` no se despliega solo: sale con el siguiente, que lo incluye. Desde el 2026-12-15 no hay `buildFilter` y CI corre en todo push a `main`: cada commit en verde se despliega en los cuatro servicios (dueño: producción corre siempre el último commit; RUNBOOK §2) |
| **El e2e bloquea** (dueño) | El `continue-on-error` solo evita que falle el *workflow*: el check del job igual sale `failure` (visto en la corrida 37549629211), así que con `checksPass` frenaría el deploy de todas formas. Se vuelve bloqueante a propósito, como ya preveía SPEC-015 §5 |
| **Reintentos: 0** | Las 7 fallas del e2e en las 60 corridas previas eran **un solo test**, `AUTH-ME-001`, y era una carrera del test, no del producto: ✅ arreglado en `1d2bdee` (50/50 en local). Con eso, cualquier falla del e2e quiere decir algo; un reintento escondería la próxima carrera |
| **Paralelizar con jobs, no exprimir una máquina** | El repo es público: minutos ilimitados, runners de **4 vCPU / 16 GB** y **20 jobs simultáneos** (plan Free). Un job más no cuesta nada |
| **E2E en CI: shards, con 1 worker** | Un shard es otra máquina con su propio SQLite sembrado y su propio `pnpm dev`: aísla los datos sin tocar ningún test. Playwright recomienda textual *"workers to '1' in CI environments to prioritize stability"* y shards para paralelizar en CI: en 4 vCPU compartidos con el servidor, más navegadores dan tests inestables, y con `checksPass` cada uno frena un deploy |
| **4 shards** (eran 3) | Cada shard paga ~55 s fijos (install, chromium, seed y arranque) más su parte de los tests, y Playwright reparte archivo por archivo: un grupo (un spec en un proyecto) no se parte. Con 3, el más cargado tenía 92 s de tests y fue el crítico (2:37 y 2:56 en dos corridas); con 4 baja a 76 s; con 5 no baja más, porque el grupo de 76 s no se divide. Render espera también al job de `a11y` (~2:18), así que ese es el piso del e2e hasta L1 |
| **Workers de Playwright: para local** | Un worker es otro navegador en la misma máquina, contra el mismo servidor y la misma base. En la Mac (i7 de 6 núcleos y 12 hilos, 16 GB) arranca en 4, no en los 6 del default: conviven `pnpm dev`, el editor y el navegador |
| **Video solo como evidencia** | El criterio 13 se cerró con el video narrado de `scripts/video-walkthrough/`; los `video.webm` de CI no los cita nada de `evidencia-m3/`. Además, **CI no sube ningún artefacto**: `upload-artifact` ≥ 4.4 ignora los directorios ocultos y la ruta es `e2e/.artifacts/` (el paso termina en verde sin subir nada) |
| **Aiken sigue en CI** | Tarda 21 s en paralelo, no está en el camino crítico, y es el único lugar que verifica sobre un árbol limpio que `plutus.json` está al día. En local corre solo si el commit toca `contracts/` |
| **`pnpm -r` hace esperar a la API** | Agrupa los paquetes por nivel de dependencia y no arranca un nivel hasta terminar el anterior: `api` (1:25) espera a `web` (2:13) sin depender de ella. En jobs separados desaparece solo; en local, `--parallel` |

#### La tabla: CI medido (corrida 37566815612, `3d386d4`, 2026-10-07)

| Job | Runners | Paralelismo adentro | Antes (un solo job) | Estimado | **Medido** |
|---|---|---|---|---|---|
| `lint` (Biome + `testids`) | 1 | — | dentro de App TS | ~0:35 | **0:21** |
| `typecheck` (build de `shared` + `tsc`) | 1 | — | ″ | ~0:55 | **0:51** |
| `test-web` | 1 | Vitest, 4 núcleos | ″ (2:13) | ~2:45 | **2:05** |
| `test-api` | 1 | Vitest, 4 núcleos | ″ (1:25, esperando a web) | ~2:00 | **2:07** |
| `test-packages` (shared + cardano) | 1 | Vitest, 4 núcleos | ″ (0:30) | ~1:00 | **0:57** |
| `build` + smoke del `startCommand` | 1 | — | ″ | ~0:45 | **0:45** |
| `audit` (reporte + gate en crítico, sin install) | 1 | — | ″ | ~0:20 | **0:26** |
| `e2e` (bloquea) | **3 shards** → **4** | Playwright, **1 worker** | 4:17, 1 worker, video en todo, no bloqueante | ~2:00 | **2:37 / 2:10 / 2:15** ← crítico (37 / 25 / 28 tests) |
| `e2e-a11y` (no bloquea, `SPEC-112`) | 1 | Playwright, 1 worker | dentro del e2e | — | **2:01** (10 tests) |
| `contracts` (fmt + check + build + diff de `plutus.json`) | 1 | — | 0:21 | 0:21 | **0:17** |
| `semgrep` | 1 | — | 0:26 | 0:26 | **0:40** |
| **Total** | **13 de 20 lugares** | | **5:16** | ~2:45 | **2:41** |

**El crítico pasó a ser el shard 1 del e2e**: Playwright corta por cantidad de tests y archivo por
archivo, y le tocaron 37 de 90. En la corrida siguiente (37567984726, ya sin video) tardó **2:56**,
40 s más que el siguiente: el video no se notaba, y la variación del runner sí. **Render espera
todos los checks, incluido el de `a11y`** (2:18 en esa corrida), aunque no bloquee. Por eso el e2e
pasó a **4 shards**: el más cargado baja de 92 a 76 s de tests. Con 14 runners quedan 6 lugares
libres para `reconcile.yml` y la corrida que queda cancelándose. L1 (`fullyParallel`) reparte test
por test; ahí el e2e baja de `test-web` y `test-api` (~2:00).

**Medido con 4 shards** (37569273172, `22c2975`): el más cargado, **2:35** (29 tests, 84 s de tests);
los otros, 1:53 / 2:08 / 1:33; `a11y`, 2:26; la corrida, **2:40** (con 3 shards: 2:41 y 3:01). La
variación entre runners es de ±20 s y pesa casi lo mismo que la ganancia: en esa corrida el shard 1
pagó 32 s de install y 26 s de chromium, contra 18 y 23 s en otro. **El fijo de cada job de e2e
(~45–60 s antes del primer test) es la próxima palanca**: cachear los navegadores de Playwright
saca los ~25 s de chromium. Va a la Fase 2.

**Al 2026-12-16** (49932830593, `915ab63`): la corrida, **1:58**; el e2e más cargado, 1:45; `test-api`,
1:18 y `test-web`, 1:15, desde que los archivos de test comparten el proceso.

#### Parte C: CI (primero)

| Paso | Qué | Toca | Hecho cuando | Estado |
|---|---|---|---|---|
| C1 | `AUTH-ME-001` deja de ser una carrera: el token se rompe con `addInitScript` en el documento nuevo, no en el viejo | `walkthrough.spec.ts` | 50/50 en local y CI verde | ✅ 2026-10-06 — `1d2bdee` |
| C2 | Render despliega solo con CI en verde: `autoDeployTrigger: checksPass` en los dos servicios | `render.yaml` + `RUNBOOK-deploy.md` §2 | el CLI de Render muestra `checksPass` en los dos, y el deploy del push siguiente arranca **después** de que termina CI, no junto con él | ✅ 2026-10-07 — `683bc25`: `render.yaml` + test en `render-config.test.ts` + RUNBOOK §2 (y su versión en inglés). El CLI muestra `checksPass` en los dos servicios, y el primer deploy después del cambio esperó a CI: con `598c9fb`, Render no creó nada con el push (03:42:17), CI terminó a las 03:45:20 y el deploy de la web se creó a las 03:45:22. **Probado también en rojo** (2026-10-07, commits de prueba revertidos): con a11y fallando a propósito (`caf702a`, 2 de 10 en rojo) el job y los 14 checks quedaron verdes y la web se desplegó 2 s después de CI; con un test de web fallando (`835f1d7`), CI en `failure` y ningún deploy en los 3 minutos siguientes. `5c3dc8b` volvió todo atrás y desplegó |
| C3 | `ci.yml` partido en los 12 jobs de la tabla, todos bloqueantes: el e2e pierde el `continue-on-error`, 3 shards (`--shard=i/3`; desde el 2026-10-07, 4) con 1 worker, reintentos 0. Se mantienen el filtro de `paths` y el `cancel-in-progress`. Los jobs de tests que lean `@plataforma/shared` compilado lo construyen antes | `ci.yml` + SPEC-015 §5 + `apps/web/CLAUDE.md` | una corrida verde con los 12 jobs y el camino crítico **medido** en esta tabla | ✅ 2026-10-07 — `3d386d4`, corrida 37566815612: 13 runners verdes en **2:41** (antes 5:16), 90 tests en los shards (37/25/28) y 10 de `a11y.spec.ts` en su job, que no bloquea por `SPEC-112`. La preparación, en `.github/actions/preparar` |
| C4 | El video sale de CI y la evidencia tiene su workflow: `video` y `trace` en `retain-on-failure`; `E2E_VIDEO=on` graba todo (`pnpm e2e:evidencia` en local); `evidencia-e2e.yml` con `workflow_dispatch` manual, suite completa con video, artefactos con retención larga y sin secrets; `include-hidden-files: true` en los dos `upload-artifact` | `playwright.config.ts` + `apps/web/package.json` + `.github/workflows/evidencia-e2e.yml` + `ci.yml` | una corrida manual del workflow sube los videos, y cada shard de CI sube sus artefactos (provocar una falla en `main` frenaría los deploys; lo que fallaba era el directorio oculto, no la falla) | ✅ 2026-10-07 — `598c9fb`: `video` en `retain-on-failure` salvo con `E2E_VIDEO=on`, `include-hidden-files` en las tres subidas. La corrida 37567984726 subió los artefactos de cada shard (antes, ninguno), y `evidencia-e2e.yml` a mano (37568314857): 100/100 en 4,7 min y 23,6 MB de capturas, videos y reporte |
| C5 | La evidencia en inglés, si describe el pipeline | `specs/evidencia-m3/1-repo-ci-tests/` + su PDF | el paquete cuenta los jobs reales | ✅ 2026-10-07 — sección "el pipeline desde el 2026-10-07" en el reporte de tests (`EVIDENCIA-2026-09-21-reporte-de-tests.md` y `test-report.md`) con la corrida 37569273172 y su log copiado; el E2E no bloqueante del 2026-09-24 queda como historia, con la causa de las fallas posteriores. Los dos README de la evidencia y el security review (es/en) nombran el job `audit`. **La parte C está cerrada** |

#### Parte L: local (después)

| Paso | Qué | Toca | Hecho cuando | Estado |
|---|---|---|---|---|
| L1 | El seed precarga datos propios por spec y el e2e corre en paralelo. **Primero medir**: correr con 4 workers y ver qué choca. Después precargar exactamente eso: los specs que escriben (`developer-units`, `developer-invite`, `evidence-flow`, `admin-certifier-invite`, hoy todos sobre el primer proyecto de la lista) reciben su propio proyecto o etapa por proyecto de Playwright, encontrado por un identificador fijo. Se precarga la condición previa, nunca la acción que el test prueba. `fullyParallel: true`; `workers` en 1 para CI y 4 para local. De paso, los shards de CI reparten test por test y `a11y` deja de cargar uno solo | `apps/api/src/db/seed.ts` + esos 4 specs + `playwright.config.ts` | el e2e local con 4 workers pasa 10 veces seguidas (~1 min contra ~3:30) | ✅ 2026-10-07 — **No hizo falta precargar datos por spec**: medido en una base recién sembrada, con 4 y con 6 workers no choca ningún spec. `fullyParallel: true`, 1 worker en CI y 4 en local (en tu Mac: 1 → 5:31, 2 → 3:40, 4 → 2:56, 6 → 3:37 con fallas). Lo que fallaba con 4 eran los tests de `a11y.spec.ts`, por timeout: recorren varias pantallas con axe y se pasaban de los 30 s con la CPU compartida; tienen 90 s propios. **10 de 10 corridas con 100/100** sin re-sembrar entre corridas, entre 2:26 y 3:16. En CI, los 4 shards se reparten test por test: el más cargado baja de 76 a 64 s de tests |
| L2 | El flujo local nuevo. `pnpm precommit` = `biome check --write` + `typecheck` + `vitest --changed` sin coverage, y Aiken solo si se tocó `contracts/` (~1 min). Orden de trabajo: `pnpm precommit && git commit && git push`; después, `gh run watch` en background y el e2e local en paralelo (antes del push, los specs relacionados; después, la suite entera). **Si CI queda rojo, arreglarlo es lo siguiente**, antes de otra feature: el deploy está frenado y lo que se acumula no llega. `verify:all` queda para demos o si CI no responde, con `test:coverage --parallel` (~85 s menos). Se reescribe la regla de `CLAUDE.md` que obliga `verify:all` antes de cada commit, y la excepción de los commits sin código desaparece | `package.json` raíz + `CLAUDE.md` §Commits y ramas y §Comandos | un ciclo completo con el flujo nuevo, medido | ✅ 2026-10-07 — `scripts/precommit.sh` y la sección §Commits y ramas de `CLAUDE.md` reescrita, con las tres capas para enterarse de un rojo: `gh run watch` después de cada push, la última corrida de `main` al arrancar cada sesión, y el mail de GitHub a quien pushea. **Descartado, medido:** correr los paquetes en paralelo (`--parallel`), en `precommit` y en el `test:coverage` de `verify:all`. Con web (jsdom) y la API compitiendo por la CPU vencieron tres tests a los 5 s, dos de ellos de los que en CI pasan siempre: un rojo falso cuesta más que los ~85 s. Un cambio en un `package.json` hace que Vitest corra todo (`forceRerunTriggers`): ese commit tardó 4:11 |

#### Fase 2, solo si se mide

En este orden (dueño, 2026-10-07): partir `a11y` va último, y solo si con los otros tres sigue
siendo el job más lento.

| Paso | Qué | Toca | Hecho cuando | Estado |
|---|---|---|---|---|
| F1 | **Cachear los navegadores de Playwright** (`~/.cache/ms-playwright`, con la versión de Playwright en la llave) e instalar solo el headless shell (`--only-shell`). Del paso de ~26 s, ~16 s son paquetes de apt (`--with-deps`), que no se cachean, y ~10 s la descarga: eso es lo que se gana, no los ~25 s estimados | `.github/actions/playwright` + `ci.yml` + `evidencia-e2e.yml` | una corrida con hit, medida | ✅ 2026-10-07 — `0cda4d9`. Con hit (37640294969, `2b61856`): de 21–29 s a **~15 s** por job (2,5 s de caché y 11 s de apt). La caché pesa 103 MiB |
| F2 | **Vitest de web en `happy-dom`**; jsdom solo en el archivo que lo pide. El entorno jsdom suma 79 s y el setup 43 s | `apps/web/vitest.config.ts` + los tests que no andaban en los dos | `test-web` medido, con el 100% de coverage | ✅ 2026-10-07 — `2b61856`. En CI (37640294969), `test-web` bajó de 2:03–2:36 a **1:23** (vitest 56 s; el entorno, de 79 a 30 s). En local (sin carga), 108 → 51 s, 1774/1774 y 100%. **Quedan en jsdom dos archivos**: el invite, porque happy-dom valida el formulario más estricto que un navegador (no recorta los espacios de un `type="email"` y da `stepMismatch` en 285000.5 con `step="0.01"`), y `controls.test.tsx`, porque en un `drop` sin archivos arma igual una `FileList` y la rama de `FileDropzone` queda sin cubrir (la avisó la coverage, no el test). Tres tests cambian solo cómo stubbean: `navigator.clipboard` y `localStorage` con propiedad propia (en happy-dom no salen del prototipo; el de `locale.ts` pasaba sin entrar al `catch`), y el nombre de las etapas tolera el espacio que happy-dom y Chrome ponen entre bloques. `test:a11y` queda en jsdom: axe lee estilos computados. **Una rama se cubría por lentitud**: el `return` del debounce de `investor.buy` dejó a CI en 99,95% (37641156526, 1774/1774 en verde) y ahora tiene su test (`036ed5d`); en local se reproduce con `CI=true` y 4 workers |
| F3 | **El e2e de CI sobre el build** (`E2E_BUILD=1`: la API compilada y `vite preview`, con el proxy de dev) en vez de `pnpm dev`: sin compilar cada página la primera vez, y más parecido a producción | `playwright.config.ts` + `ci.yml` + `evidencia-e2e.yml` | los shards medidos; si no bajan, se revierte | ✅ 2026-10-07 — `6e913d8`. En 37641156526 y 37642437841, el paso de E2E bajó de 33–75 s a **22–36 s** y el de `a11y` de 75 a ~50 s; el build suma 8–15 s. El job de e2e más lento, de 2:15 a **1:42**; `a11y`, de 2:25 a **1:53–1:58** |
| F4 | **Partir el job de `a11y` en 2 shards**, solo si después de F1–F3 sigue siendo el más lento: Render lo espera aunque no bloquee | `ci.yml` | se decide midiendo | **no hace falta, medido** — en 37641156526 y 37642437841 `a11y` (1:58, 1:53) ya no es el más lento: va detrás de `test-api` (2:03, 2:39). Partirlo no adelanta el deploy. Lo que manda ahora es `test-api` (vitest ~88 s estable; el resto es el install, que varía entre runners) |
| F5 | **Sin apt en los e2e y con tope de tiempo**: la acción de Playwright deja de correr `install-deps`/`--with-deps`, y los jobs de e2e y `a11y` llevan `timeout-minutes: 10` | `.github/actions/playwright` + `ci.yml` | una corrida verde sin apt | ✅ 2026-10-07 — `68f5d80`, corrida 37676929503: los cuatro shards y `a11y` en verde sin apt; el paso de Playwright, de ~15 s a **3–4 s**, y cada job de e2e entre 75 y 87 s. El porqué: en la corrida 37674634828 (`df9e68c`), los shards 1 y 3 no llegaron al mirror `azure.archive.ubuntu.com`, cayeron a `archive.ubuntu.com` y `apt` se colgó bajando las listas: 14 min sin avanzar, sin timeout, y el deploy frenado. Los shards 2 y 4 llegaron al mirror y bajaron 12,6 MB en 1 s. En un runner sano, `install-deps` no instalaba ninguna librería que el headless shell necesite (todas *already the newest*): solo 9 paquetes de fuentes (CJK, unifont, xfonts) y 5 actualizaciones de mesa y freetype |

#### Descartado, con motivo

| Qué | Por qué no |
|---|---|
| Shards de vitest web | El umbral del 100% se mide sobre el total: hace falta un job más, después, que junte los reportes (~0:40). ~2:20 contra ~2:45, a cambio de tres jobs y un merge de coverage |
| E2E selectivo en CI (solo lo tocado) | No adelanta el deploy (el e2e no es el job más lento); `--only-changed` sigue los imports de los specs, que no importan la app; `shared`, la API, el router, la auth y el diccionario tocan todo (el cambio de loaders de SPEC-614 rompió `AUTH-ME-001`); y con `checksPass` un test que no corrió no frena nada. **En local sí** |
| Un bot de Biome commiteando a `main` | Desincroniza el checkout en cada push, pide permiso de escritura y dispara otra corrida. Arreglar cuesta 2 s en el pre-commit; CI solo verifica |
| Más workers de Playwright en CI | Playwright recomienda 1, y un test inestable frena un deploy. Si algún día se mide estable con 2, se sube |
| Sacar Aiken de CI | No está en el camino crítico y es el único lugar que verifica `plutus.json` |

**M3: el plan está cerrado entero, y Catalyst lo aprobó el 2026-10-30.** Una sola cosa dependía de
esa aceptación: **el criterio 3 se cierra por documentación** (D-090, D-091 y D-092), sin construir
signers ni percentages, por la regla de precedencia del dueño (entregables M2/M3 sobre el SOM,
2026-09-09). "Signers configurables" no existe en ningún entregable, igual que `progressPercentage`.

### Revisión externa del paquete de M3 (2026-10-05)

Alguien del equipo leyó `evidencia-m3/` contra el SOM y marcó cinco diferencias. Las cinco son ciertas
en el código; cuatro ya estaban decididas (D-028, D-089, D-090/D-091/D-092), pero **la relectura vive
solo en castellano, en `DECISIONS.md`**: el paquete en inglés no la cuenta, y un reviewer ve lo mismo
que vio la revisión. Se resuelve explicando, no construyendo — tocar el validador cambia el script hash
e invalida las 180 TXIDs, el video y el reporte de Aiken.

| # | Qué | Estado |
|---|---|---|
| 1 | Nota en inglés en `evidencia-m3/` con la lectura del SOM: roles/signers (D-092, D-020), percentages (D-090/D-091), timeouts y fallback (D-089), *"rejects unsigned evidence"* (D-028, `STAGE_EVIDENCE_UNATTRIBUTED`), cada una con su código y su test. Decir de frente que la lectura es nuestra, sin forzar el vocabulario | ✅ 2026-10-05 — [`evidencia-m3/reading-of-the-som.md`](evidencia-m3/reading-of-the-som.md), que suma Plutus V2 → V3. Sale de D-020/D-028/D-058/D-089/D-090/D-091/D-092: si cambia una, se actualiza en el mismo commit |
| 2 | Error budget: fijar el objetivo (propuesta: 99% de requests sin 5xx en 30 días) y reemplazar el *"What is not in place yet"* de `5-ops/monitoring-screenshots.md` | ✅ 2026-10-05 — 99% sin 5xx en 30 días (dueño). Medido el 2026-10-05 en Tempo: **99,98%** (22 de 138.796). Sobre trazas y no sobre `http.server.request.duration`: cada arranque en frío reinicia el contador y `increase()` da 0 errores. Sin alerta: se revisa a mano hasta mainnet |
| 3 | Sacar el ejemplo con `progressPercentage` de `apps/api/scripts/generate-api-docs.ts` (ruta borrada, no llega ni al Postman ni al OpenAPI) | ✅ 2026-10-05 |
| 4 | La carta de los pilotos: la fila 1 de `evidencia-m3/README.md` citaba el ítem sin *"pilot participant letter of confirmation"* | ✅ 2026-10-05 — el README cita el ítem completo y dice que la carta existe y fue enviada aparte; no va al repo |
| 5 | El cron `reconcile.yml` en rojo desde el 2026-10-03 (repo público: un reviewer lo ve en Actions) | ✅ 2026-10-05 — la causa no era el arranque en frío sino el `AnchorPort`: desde ESM termina de inicializarse ~25 s después de que la API escucha (Tempo: las llamadas a Blockfrost del arranque caen 17–25 s después del `POST /reconcile`, que da 500), y `anchorPort()` tiraba. En esa ventana un anclaje de evidencia o de transición quedaba `Failed`. Ahora el dominio espera con `anchorPortListo()`. Probado en producción: el cron disparado 8 s después de que `9cce336` quedó live (run 37388719313) tardó 21 s, esperando al puerto, y salió verde |

### Fase 1 — emprolijar la app como está

El diseño de cada ítem está en
[`AUDITORIA-2026-10-01`](AUDITORIA-2026-10-01-arquitectura-api-y-web.md) §9; el estado, acá.

| # | Qué | Estado |
|---|---|---|
| 1 | Reclamar antes de anclar (firma, rechazo y los dos anclajes de evidencia) | ✅ 2026-10-01 — `apps/api/test/reclamar-antes-de-anclar.test.ts`; en producción, dos firmas simultáneas dejaron una sola |
| 2 | El ciclo del dossier rechazado | ✅ 2026-10-01 |
| 3 | Sacar `awaitTx` de la request | ✅ 2026-10-01 — en Preprod, alta de proyecto 18,5 s y transición 4,2 s. Límite medido en `yaci.test.ts`: una instancia recién arrancada no avanza un hilo antes del bloque |
| 4 | La pasada de prosa | ✅ — §4 comentarios en `packages/` y `apps/`; `contracts/` queda como está (dueño, 2026-10-01: es mucho más simple). §6 documentación ✅ 2026-10-01: el estado en esta tabla, lo cerrado en `archive/` y cada `CLAUDE.md` recortado a trampas vigentes (2.457 → 743 líneas; la narración, en `archive/CLAUDE-subarboles-hasta-2026-10-01.md`) |
| 5 | W0: observabilidad diferida, un diccionario por idioma, decidir PostHog | ✅ 2026-10-02 — JS inicial de **249,1 → 125,8 kB gz** (build con DSN y key, como en Render). Sentry (28,6 kB) y PostHog (90,6 kB) bajan con `import()` solo si su variable existe y, desde el 2026-10-06, cuando el navegador queda libre después del primer pintado (`programarObservabilidad`): antes arrancaban junto con el render. Login de producción, celular simulado (2026-10-06): LCP 2,4–3,7 → 1,6–2,0 s, TBT 90–220 → 90–110 ms, CLS 0. Desde el mismo día, PostHog es el núcleo slim sin extensiones (páginas vistas y sesiones, 90,8 → 47,7 kB gz) y los web vitals los mide Sentry con `browserTracingIntegration` (28,6 → 48,1 kB gz): 24 kB menos en total, mismo TBT; en-US (7,8 kB) baja solo si es el idioma guardado, y `main.tsx` lo espera antes del primer paint (visto en Chromium: ningún frame en castellano). PostHog se decide después de M3 (abajo) |
| 6 | [`SPEC-603`](archive/SPEC-603-la-api-y-la-base-en-la-misma-region.md) | La API (Oregon) y Turso en la misma región: cada viaje a la base costaba ~70–120 ms medidos | **cerrada 2026-10-06** · 🟡 — opción B: la base pasó a `propnexus-west` (`aws-us-west-2`), ~16 ms por viaje |
| 7 | W1 = [`SPEC-601`](archive/SPEC-601-el-guard-de-rol-vive-en-el-router.md) con armazón en el layout | ✅ 2026-10-02 — aprobada por el dueño. `pnpm verify:all` en verde, `pnpm e2e` 100/100 y la pasada manual de §Verificación hecha en Chrome (2026-10-02): login de buyer → buy → units → favorites con un solo `/auth/me`, y en 3.599 frames el mismo header y ningún `<main>` vacío |
| 8 | `SPEC-402`, `SPEC-407`, `SPEC-408` | `402` ✅ 2026-10-02 — producción medida: cero filas fuera de forma, sin migración. `407` ✅ 2026-10-02 — el `outputRef` sale de la salida con el token. `408` ✅ 2026-10-02 — el datum pasa por `stageDatumSchema` y `verify` exige el thread token |
| 9 | `SPEC-222` PWA (rama `spec-222-pwa`) y la pasada manual de `SPEC-112` | `222` implementada en la rama, sin mergear: se mergea recién después de entregar M3 (dueño, 2026-09-30: revertir el commit no desinstala un service worker). **La condición se cumplió el 2026-10-30**; espera el sí del dueño (§En paralelo, camino 9). `112`, más adelante (dueño, 2026-10-02): camino 7 |
| 10 | [`SPEC-610`](archive/SPEC-610-menos-viajes-a-la-base-por-request.md) menos viajes a la base por request, sin cambiar la API: `GET /stages/:id` hace 7 en serie y un `PATCH` 6, porque Kysely serializa todas las consultas del proceso | ✅ 2026-10-02 — aprobada por el dueño. Pasos 0–7: `GET /stages/:id` 7 → 2, `PATCH /stages/:id` 6 → 2, `GET /projects/:id` 5 → 2, `GET /projects/:id/stages` 5 → 2, y dos requests simultáneas ya no se turnan. `pnpm verify:all` y `pnpm e2e` 100/100 · 🟡 |

### Fase 2 — la migración, módulo por módulo

El plan, el acople y la regla de salida están en [`SPEC-611`](SPEC-611-la-migracion-fase-2.md)
(D-102); el estado, acá. Arranca el 2026-10-02 con A0, a pedido del dueño, con lo que queda abierto de
la Fase 1 (ítems 6 y 9) en paralelo: ninguno de los dos la frena.

**Lo próximo (dueño, 2026-10-06): el plan de CI de arriba, y después A0.2, A1 y A2** (`614` está hecha). **A0.2, A1 y A2 están en `main` desde el 2026-10-07, revisados por el dueño, y en producción** (`fb81ba9` live en los dos servicios): `609` queda libre para la segunda persona. **Antes de A3, en este orden** (dueño, 2026-10-07): [`SPEC-618`](archive/SPEC-618-las-transacciones-interactivas-y-sqlite-busy.md) (✅ 2026-10-07: medido contra Turso, no era de producción) y `notify` atómico (`SPEC-613` §La decisión, ✅ 2026-10-07). Los hace el dueño, en ese orden; desde `609` se suma una segunda persona en la web y se
alternan (el reparto, en `SPEC-611` §Quién hace qué). `614` va primero porque no espera a la API y
es lo que más se nota: volver a una pantalla deja de pedir todo de nuevo (Paso 1) y los datos salen
con el hover (Paso 2). Las cascadas de pedidos y la forma con Suspense siguen en W3/W4.

La propuesta de calendario, junto con mainnet, está en
[`PLAN-2026-10-05-mainnet-y-fase-2.md`](PLAN-2026-10-05-mainnet-y-fase-2.md) §3.

| Paso | Qué | Spec | Estado |
|---|---|---|---|
| A0 | La API en ESM y el entorno en un solo lugar | [`612`](archive/SPEC-612-la-api-en-esm-y-el-entorno-en-un-lugar.md) | **✅ 2026-10-07** — **A0.1 (ESM) ✅ 2026-10-02**: 683 requests idénticas a `main` en los cuatro escenarios de observabilidad, `verify:all`, e2e 100/100, `test:s3`. En producción desde el 2026-10-02 22:11 UTC: `/health`, 401 y 404 como antes y logs limpios; el trace nuevo en Tempo, visto el 2026-10-07. **A0.2 (`platform/config.ts`) ✅ 2026-10-07** (`5f07934`, en producción con `fb81ba9`): 653 requests y spans idénticos a `main`, e2e 100/100, `test:s3` 6/6 y, en producción, un login con su trace en Tempo (2026-10-07, SPEC-612 §A0.2) |
| A1 | Los cimientos de los módulos | [`613`](SPEC-613-los-cimientos-de-los-modulos.md) | **✅ 2026-10-07** (`0953233`): `ErrorCode`, `Result`, IDs con marca, `audit`/`notify`/`anclarConReclamo` en `platform/` y el esquema contra los tipos. **`notify` atómico ✅ 2026-10-07** (SPEC-613 §La decisión). **Decidido por el dueño (2026-10-07), abierto:** los IDs con marca módulo por módulo (`615`/`616`/`609`) y el `SQLITE_BUSY` en [`618`](archive/SPEC-618-las-transacciones-interactivas-y-sqlite-busy.md) (✅ 2026-10-07) |
| A2 | El contrato en `shared`, el router raíz y los guards como `meta` | [`607`](SPEC-607-una-sola-capa-de-api.md) | **✅ 2026-10-07** (`a381d14`): router raíz vacío antes de Express, `procedimiento(guard)`, `guardOrpc` antes de validar (Paso 0 probado en rojo), contexto inyectable y la matriz leyendo de las dos fuentes. 653 respuestas idénticas a `main`, un span `routerOrpc` más por request, e2e 100/100. El contrato en `shared/contract/` nació vacío con `609` y lo empezó a llenar A3 (SPEC-607 §A2) |
| W2 | La fábrica de queries, `staleTime` y `claveDeError` (Paso 1) y los loaders con `prefetchQuery`, por rol (Paso 2) · el cliente desde el contrato | [`614`](archive/SPEC-614-la-fabrica-de-queries.md) · [`609`](SPEC-609-el-cliente-sale-del-contrato.md) | **`614` ✅ 2026-10-06**: Paso 1 y Paso 2 (`verify:all`, e2e completo, medición con Playwright en la spec; la verificación a mano del Paso 1, hecha el 2026-10-07: SPEC-614 §Paso 1, Cómo quedó). Las cards precargan con hover · **`609`: la infraestructura ✅ 2026-10-07**, sobre el contrato vacío: la entrada `@plataforma/shared/contract`, `contract.min.json` con su test de frescura, `fetchConSesion` compartido y `crearCliente` con `OpenAPILink`, y Zod fuera del bundle probado en rojo. Los métodos de `port.ts` se migran con su vertical en A3/A4 (SPEC-609 §La infraestructura) |
| A3 + W3 | El piloto `dossier` | [`615`](SPEC-615-el-piloto-dossier.md) | **A3 hecho el 2026-10-07** (SPEC-615 §A3): el módulo implementa el contrato de `shared`, el dossier nace con la venta y ninguna lectura lo escribe. La migración 0013 y el módulo salen con backup de Turso antes. **W3 hecho el 2026-10-22** (SPEC-615 §W3): las 6 pantallas con `loader` que espera, `useSuspenseQuery` y sus tres estados (carga, error, 404), la vista de artefactos compartida y los métodos del dossier por el cliente del contrato. **La regla de salida, leída por el dueño el 2026-12-01: sigue.** La medición (SPEC-615 §La regla de salida) dio 1.499 → 1.578 líneas, no más chico; el dueño eligió completar la serie igual ("hacelo"), por lo que se gana al cerrar A5: una sola forma de autorizar, de fallar y de llamar a la API. El endpoint de pantalla del investor queda como está (dueño, 2026-10-22): se revisa con `SPEC-616`. Los IDs con marca en las salidas, hechos el mismo día. Las decisiones: el notary sigue con `soloRol`, la fila nace al aceptar la invitación y la evidencia de M3 se congela (D-103) |
| A4 + W4 | El resto, módulo con su rol | [`616`](SPEC-616-el-resto-modulo-por-modulo.md) | **arranca el 2026-12-01**, en dos tandas (SPEC-616 §Las dos tandas): primero `notification`, `profile`·`user`·`auth` y `audit`, que las máquinas de estado no tocan; después `unit`·`invitation`·`contract`·`payment`, `evidence`, `stage` y `project`, cuando M1–M5 estén en `main`. Los módulos de M4 (`disputas`, `encuestas`, `metricas`) ya nacieron con la forma nueva (SPEC-611) y no cuentan entre los siete. **1 `notification`, API (2026-12-01)**: `modules/notificaciones/` implementa `contrato.notificaciones` (contador, marcar leída y el listado del investor), `notifications.routes.ts` se borró y la `MATRIZ` no cambió (`981e102`, en producción). **W4 (2026-12-01)**: `investor.notifications` e `investor.unit.$unitId.notifications` con Suspense, sus estados de error y no encontrada, el filtro en la URL, los tres métodos de `port.ts` por el cliente del contrato y los ids de notificación con marca. **Suspendida el 2026-12-02 (D-108)**: el resto pasa directo a HttpApi |
| A5 + W5 | Una sola forma | [`617`](SPEC-617-una-sola-forma.md) | **suspendida el 2026-12-02 (D-108)**: R3 del stack nuevo la reemplaza |

### Las máquinas de estado (dueño, 2026-12-01)

Los hallazgos están en [`AUDITORIA-2026-12-01`](AUDITORIA-2026-12-01-maquinas-de-estado.md); los
pasos y las decisiones, en [`PLAN-2026-12-01`](PLAN-2026-12-01-maquinas-de-estado.md); el estado, acá.

| # | Qué | Cierra | Estado |
|---|---|---|---|
| M0 | La auditoría, el plan y esta tabla | — | ✅ 2026-12-01 |
| M1 | Compuerta para tests de carrera, máquinas como datos, `transicionar`, invitación y unidad | H4, H5, H6 | ✅ 2026-12-01 — `maquinas-invitacion-unidad.test.ts`; `investor-routes-coverage.test.ts` asertaba H5 y ahora usa su propia unidad |
| M2 | El stage y su evento en un solo lote | H1 | ✅ 2026-12-01 — `maquinas-stage-evento.test.ts`. El audit de la transición sigue después del anclaje: la pantalla del audit log lee el TXID de su `metadata`, y el audit es append-only |
| M3 | La evidencia vuelve a mirar el stage al insertar | H7 | ✅ 2026-12-01 — `maquinas-evidencia-stage-cerrado.test.ts`, rojo contra el código anterior. La ventana estaba entre la segunda lectura del stage y el `INSERT`, con la subida al storage en el medio |
| M4 | `sincronizarHilo` y `STAGE_THREAD_BEHIND` | H2, H3, H8 | ✅ 2026-12-01 — `maquinas-hilo.test.ts`. `retry-anchor` con el hilo abierto lo sincroniza en vez de responder `THREAD_ALREADY_OPEN`; el certifier recibe `STAGE_THREAD_BEHIND` con su código y la pantalla le dice que reintente. El "reanudar" del developer sigue sin mostrar errores, como antes |
| M5 | Firmar y rechazar con el `masterHash` que vio el notary | H9 | ✅ 2026-12-01 — `maquinas-firma-con-hash.test.ts`. `{ masterHash }` obligatorio en el body de los dos (`BREAKING CHANGE`; el path de M2-D5 no cambia); si no es el vigente, 409 `DOSSIER_CHANGED` sin reclamar ni anclar, y la pantalla relee y lo avisa. `DOSSIER_TRANSITIONS` pasó a `MAQUINA_DOSSIER` |
| M6 | `reanclar` los anclajes por commitment | H10, H11 | ✅ 2026-12-02 — `maquinas-reanclar.test.ts`, rojo contra el código anterior. Firmar y liberar de nuevo reanclan el mismo evento; `POST /evidence/reconcile` barre las firmas, liberaciones y aceptaciones `Failed` o declaradas hace más de 10 min y las devuelve en `reanclados`. La evidencia sigue con su reintento propio. **Contra mainnet, el cron diario de `reconcile.yml` reancla lo que encuentre, con fee** |
| M7 | Un solo escritor por máquina, fijado por un test | la deriva | ✅ 2026-12-02 — `un-escritor-por-maquina.test.ts`, rojo contra el código anterior. `MAQUINA_DISPUTA` y `MAQUINA_ANCLAJE` en `shared`; la invitación del certifier usa la de compra. `CertifierInvitation`, `Dispute` y los nueve escritores de `OnChainEvent` van por `transicionar`; `Stage.state`, el dossier y la venta de la unidad quedan como escritores con nombre en el literal del test. El recibo de un anclaje ya no toca el estado, y `retry-anchor` reclama el mint `Failed` antes de reintentarlo (antes lo revivía el recibo). **Para M9:** `PATCH /projects/:id` (admin) escribe `Project.status` libre por el body, contra lo que dice la auditoría ("nada lo cambia"). Cerrado en M10 |
| M8 | Migración `0016`: índice parcial de invitaciones y triggers de dominio | H6, H12 | ✅ 2026-12-02 — `migration-0016-dominios-de-estado.test.ts`. `Invitation_pending_key` y 16 triggers `BEFORE INSERT`/`UPDATE OF` con el dominio de los ocho `status`/`state` y las combinaciones de H12; un `RAISE` sale 500, porque es el código el que se equivocó. `sold` exige `Contract` al vender (al insertar no se puede: la FK lo pide antes). Backup de las dos bases en `~/Backups/propnexus/2026-12-02/`: mainnet sin filas que violen nada; Preprod con 12 (11 unidades `sold` sin comprador de Torre Volumen y la 4B de Torre A con contrato, del guion del video) que se dejan: los triggers solo miran las escrituras de lo que guardan. 20 tests plantaban filas imposibles; la telemetría *reserva → escrow* perdió el respaldo a `updatedAt` (`withBlockTimestampCount` es ahora `sampleSize`) |
| M9 | Los estados sin evento de entrada, declarados | P9 | ✅ 2026-12-02 — `DOMINIO_UNIDAD` y `DOMINIO_PROYECTO` en `shared/src/maquinas.ts`: el estado inicial, que usan las altas de la API, y los que ningún evento produce (`Unit.delivered`; `Project` salvo `planning`). El test exige que todo valor del enum nazca, sea destino de un evento o esté en esa lista. Se quedan en el enum porque M2-D1 y M2-D3 los muestran. **Para el dueño:** el admin escribe `Project.status` libre en `POST` y `PATCH /projects` (`SPEC-221`); queda declarado tal cual, sin máquina, hasta que se decida si el proyecto la tiene. Decidido en M10 |
| M10 | El estado del proyecto sale de sus etapas | P9, la pregunta de M7 y M9 | ✅ 2026-12-03 (D-110) — `estadoDelProyecto` en `shared` y su SQL en `platform/estado-del-proyecto.ts`, en las ocho lecturas que devuelven `Project` y en el filtro `?status=`; `estado-del-proyecto.test.ts` compara los dos en las 21 combinaciones de hasta dos etapas. `POST` y `PATCH /projects` ya no aceptan `status`, y `DOMINIO_PROYECTO` se fue: el proyecto no tiene escritor. Antes, todo proyecto del alta decía "Pre-construcción" para siempre. **El mismo día, a pedido del dueño:** `delayed` salió del enum (quedan los tres de M2-D1) y la migración `0019` borró la columna `Project.status` y sus dos triggers (`migration-0019-sin-estado-de-proyecto.test.ts`), con backup de las dos bases en `~/Backups/propnexus/2026-12-03/` |

### El stack nuevo (propuesta, 2026-12-01)

El plan para llevar la app al stack de la guía del dueño del 2026-12-01 (Vite+, TS 7, Effect 4,
HttpApi, Better Auth, Postgres, React Aria, Paraglide; sin TanStack Start: la web sigue estática) está en
[`PLAN-2026-12-01-stack-nuevo.md`](PLAN-2026-12-01-stack-nuevo.md): fases R0–R7, cada una con su gate.
**Aprobado en su recorte de la semana el 2026-12-02 (D-108)**: A4 y A5 (`616`, `617`) suspendidas,
porque R3 migra los mismos módulos a HttpApi, y Better Auth antes que R4.
Las máquinas de estado (M3–M9) van antes que R1.

**R0, la parte de HttpApi: hecha el 2026-12-01** ([`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md)):
Effect 4.1.7 sirve el dossier y la subida de 200 MB con el mismo arnés (401 → 403 → 400 → 404), el
guard de hoy como middleware y la subida igual que Multer; cuesta +0,35 s de arranque estimado y
+62 kB gz si la web usa `HttpApiClient`. Falta lo que pide Render (rewrite, arranque allá) y los
ítems 6–8. Las decisiones de §1 que esta semana necesita, cerradas en D-108.

### La semana del 2026-12-02: los tres frentes

Qué, quién, en qué orden y qué no se pisa, en
[`PLAN-2026-12-02-la-semana-de-los-tres-frentes.md`](PLAN-2026-12-02-la-semana-de-los-tres-frentes.md),
repartido por carril (por cadena de dependencias, no por frente). **D1–D7 cerradas por el dueño el
2026-12-02 (D-108).** Cada carril toca solo sus filas. M7, M9, B2 y P4 salieron a mainnet
el 2026-12-02.

| Carril | Tareas | Estado |
|---|---|---|
| **A** — auth y tokens (el camino crítico) | B1 ✅ · B0 ✅ · B2 + B3 ✅ · P4 ✅ · P1 ✅ · P5 | **P1 ✅ 2026-12-02** ([`SPEC-701`](SPEC-701-el-mcp-de-la-app.md) R3): `Idempotency-Key` en las tres altas (proyecto, unidades, invitaciones), con la `0018` (`IdempotencyKey`): el reintento con la misma clave y el mismo body devuelve la primera respuesta; mientras corre, 409 `IDEMPOTENCY_IN_PROGRESS`; con otra ruta u otro body, 409 `IDEMPOTENCY_KEY_REUSED`. La web manda una clave por intento · **P4 ✅ 2026-12-02** (`SPEC-701` R5): `apiKey` con `pnx_`, el comando `agente:token`, el canal y el token en el audit por contexto, y el alcance contra la clase de la ruta (403) · **B2 + B3 ✅ 2026-12-02** (D-109, [`SPEC-801`](SPEC-801-b0-el-spike-de-better-auth.md) §B2): Better Auth detrás de `sesionDesde`, con la `0017` (y `ApiKey` y `AuditLog.canal` para P4) · **B1 ✅ · B0 ✅ 2026-12-02** (D5 = `apiKey`) · **Falta P5**: espera a P3 (carril P)
| **E** — Effect y HttpApi | E1a ✅ · E2 ✅ (gate aprobado) · E1b ✅ · E3 ✅ · E4 | **E1a ✅ 2026-12-03**: `effect` 4.1.7 en la API y `platform/servicios/` con `Entorno` (`entorno()` leído en cada acceso), `Db` (envuelve `enLote`, `transicionar` y `anclarConReclamo` sin tocarlos; una falla de la base es un defecto con el error original), `Audit` y `CurrentUser` (sobre `sesionDesde`), cada uno con `layer` y `layerTest`, y `ERRORES`: un error con tag por código de `ERROR_CODES`, con su status y su clave. La hora es el `Clock` de Effect (`TestClock` en los tests), sin servicio propio · **E2 ✅ 2026-12-04, gate aprobado por el dueño el mismo día**: `dossier` en Effect sobre `Db` y `Audit`, corrido desde oRPC por `correr` (un `ManagedRuntime` con `capaDeProduccion`), y los tres números en `PLAN-2026-12-01` §R2 · **E1b ✅ 2026-12-04**: `Anchor` y `Notify`, y `disputas`, `encuestas`, `metricas` y `notificaciones` en Effect; `Result` borrado; `Storage` espera a `evidence` · **E3 ✅ 2026-12-04** ([`SPEC-802`](SPEC-802-e3-el-httpapi-delante-de-express.md)): el HttpApi montado entre oRPC y Express con `makeHandler` + `FindMyWay`, el contrato en `@plataforma/shared/http-api` (con `ERRORES`; el índice sigue sin `effect`), `Autorizacion` con la regla como anotación y `CurrentUser`, y `GET /notary/dossiers/:id` servido por él · **Falta E4** |
| **P** — la superficie del MCP | P0 ✅ · P2 ✅ · P3 · P6 · P1 (con tres personas) | **P2 ✅ 2026-12-03** ([`SPEC-701`](SPEC-701-el-mcp-de-la-app.md) §P2): `catalogoDeTools(documento, rutasParaAgente())` en `platform/catalogo-de-tools.ts`, 57 tools como dato (56 `lectura`/`libre` y el alta como única `ancla`), sin las de archivos; la lista, fija en `catalogo-de-tools.test.ts` · **P0 ✅ 2026-12-02** ([`SPEC-701`](SPEC-701-el-mcp-de-la-app.md) §R7): `@modelcontextprotocol/server` 2.4.0 en Express con `toNodeHandler`, no xmcp; el `McpServer` de `effect/ai` se revisa con R4. Fija que P2 produce un catálogo de datos y que solo P3 importa el SDK · P3 y P6, sin empezar |
| **M** — máquinas de estado | M6 ✅ · M7 ✅ · M9 ✅ · M8 ✅ | ✅ 2026-12-02 |

### Fuera de alcance de M3

| Qué | Por qué |
|---|---|
| **Mainnet** | No cuenta para M3 (dueño, 2026-09-09). Desde el 2026-10-23 sale en un entorno aparte, sin tocar Preprod (D-013 revisada): §Antes de mainnet |
| **Fusionar anclaje + transición** | Ahorra ~5% del costo on-chain; es 🟡 sobre el core de anclaje. Después de la prueba de volumen, que da la distribución real. Detalle en `specs/PROPUESTA-2026-09-09-fusionar-anclaje-evidencia-transicion.md` |
| **`TOPE_POR_LECTURA`** | Medir una carga real antes de tocar el número. El disparador por lectura ya se arregló (2026-09-09) |
| **"Contenido en `Pending`"** | Mejora de UX, ningún criterio la pide. Necesita que el listado de stages devuelva el anclaje y reconcilie |
| **Columna `AuditLog.projectId`** | Sacaría el mapeo fail-closed de `auditScope`. Pide backfill que para filas viejas no tiene respuesta |
| **`validationCritical` siempre `true`** | Config muerta con rama viva y testeada en el validador. No molesta |
| **Upload directo del navegador a R2 (sin pasar por Render)** | Hoy el archivo hace escala en `UPLOAD_DIR` (Multer a disco, en streaming) antes de llegar al bucket. **Ojo: el argumento de RAM que figuraba acá no aplica a Multer** — con `diskStorage` el body no pasa por memoria (`SPEC-218` §Los hallazgos); lo que pesa es disco efímero y latencia. Un presigned URL lo evitaría, pero es un cambio de forma real (CORS, flujo de 3 pasos en el front) y el hash sigue teniendo que releerse desde R2 igual (D-027). **Después de mainnet** — el diseño y el costo, en [`specs/archive/CLAUDE-argumentos-de-las-reglas-2026-09-20.md`](archive/CLAUDE-argumentos-de-las-reglas-2026-09-20.md) §Anexo |
| **Si PostHog sigue** | Desde el 2026-10-06 solo hace web analytics (páginas vistas y sesiones) con el núcleo slim, 47,7 kB gz: anónimo en el login, identificado por ID opaco y rol para inversor y desarrollador, y nada para escribano, certificador y admin. Antes contaba una sola página vista por carga del sitio (casi siempre `/login`); ahora, una por pantalla. Los web vitals los mide Sentry. No se saca antes de que Catalyst acepte M3: la evidencia del criterio 14 muestra su vista de web analytics en vivo (dueño, 2026-10-02). M3 se aceptó el 2026-10-30, pero la evidencia de mainnet de M4 también lo muestra: ahora espera a M4. Sacarlo después ahorra esos 47,7 kB y la ejecución que hoy cae en el TBT |
| **La espera al crear un proyecto** | ✅ 2026-10-22: mientras crea, abajo del botón, un `role="status"` dice que se registra cada etapa en Cardano y que tarda unos 20 s (los 18,5 s medidos en Preprod) |
| **"Evidence by stage" del investor no abre una etapa en curso** | ✅ 2026-10-22, siguiendo M2-D4 P9 (dueño): el chip mira el anclaje del **paquete de evidencia** (`EVIDENCE_ANCHOR` con `referenceId` del paquete), no el de la transición a `Completed`. Dos estados, como fija el patrón: anclado si la evidencia tiene TXID, terminada o no la etapa (eso lo dice el timeline). Con el TXID viejo, `MerkleRootProof` mostraba la raíz del paquete junto a la transacción de otra cosa. Un chip anclado sin paquete ya no se puede tocar |
| **El "Certify" de la cola del certifier solo abre la etapa** | En "Assigned" y en el panel, el botón de cada etapa dice "Certify" pero navega a `/certifier/stage/:id` (`AssignedStagesQueue.tsx:60`); el que certifica de verdad está abajo de esa pantalla, al lado de "Observe". Confunde justo antes de una acción irrepetible. Visto grabando T18 (2026-10-01). **Queda como el diseño** (dueño, 2026-10-22): la captura 55 y M2-D5 fila 55 piden *Certify* en la cola, y la captura manda (regla 1). El primer toque no hace nada irreversible: abre la evidencia antes del botón que certifica |

### Antes de mainnet

**Ninguna de estas bloquea la entrega de M3 — ninguna toca los 16 criterios del SOM, y por eso están
acá y no en la lista de trabajo.** Pero tampoco son "para siempre después": son las decisiones que
hay que tomar (con plata, tiempo o riesgo de por medio) antes de habilitar `CARDANO_NETWORK=Mainnet`,
y hoy vivían dispersas entre `DECISIONS.md`, `specs/README.md` y los `CLAUDE.md` de cada subárbol.
Esta tabla es el punto de partida cuando llegue el momento — no hay que releer las cuatro auditorías
del 2026-09-11 de nuevo.

| # | Qué | Por qué espera | Detalle |
|---|---|---|---|
| 1 | Habilitar la red: runbook + `CARDANO_NETWORK=Mainnet` | ✅ **En vivo desde el 2026-10-31** — D-013 revisada y el código listo el 2026-10-23 (`Mainnet` en el factory, la guarda de `motivoParaNoAnclar()`, `render.mainnet.yaml` y `wallet:new` para las dos redes); la salida, en la lista de abajo | D-013, `RUNBOOK-mainnet-cutover.md` §1 |
| 2 | Custodia y rotabilidad de la clave del `admin` | ✅ **Decidida 2026-10-23: queda simple** (dueño). El control es la custodia y la detección a mano del plan (§4) | D-093, D-105, [`SPEC-304`](archive/SPEC-304-la-clave-del-admin-no-se-puede-rotar.md) |
| 3 | Unicidad del hilo on-chain + tope de `evidence_root` | ✅ **Decidida 2026-10-23: no se hace** (dueño). Mainnet sale con el validador de hoy; la unicidad la sostiene `SPEC-301` en el backend | D-105, [`SPEC-305`](archive/SPEC-305-el-proximo-cambio-de-script-hash.md) |
| 7 | Las 2 ADA bloqueadas por etapa (20 por proyecto de 10 etapas) | ✅ **Aceptadas 2026-10-23** (dueño). Las alternativas para cuando el costo pese, en D-105 | D-105, `specs/REPORTE-2026-09-10-prueba-de-volumen.md` |
| 8 | **Idea:** Koios en vez de Blockfrost, o como segunda fuente | Hoy dependemos de una sola empresa (D-005). Koios es comunitario, no pide key, y cualquiera puede verificar un TXID contra la misma fuente que usamos (el 2026-10-01 confirmó dos tx de Preprod que Blockfrost ya había confirmado). Lucid ya trae el provider; Blockfrost está atado solo en `factory.ts` y en el `fetch` de `confirmedAt`. **Sin medir:** que el provider de Koios evalúe bien Plutus V3. Primer paso: `yaci.test.ts` con ese provider. Paso intermedio más barato: Koios solo como respaldo de `confirmedAt` | D-005 |

**El legal greenlight** de counsel/notario (criterio 2 de M4) **está firmado** (dueño, 2026-10-23).

**Lo que falta para la salida**, en orden (`RUNBOOK-mainnet-cutover.md` §1 y el gate del plan, §5):

1. ✅ Un seed que cree solo el admin: `db:seed:admin` (2026-10-30, D-106).
2. La infraestructura, en free tier (D-105, 2026-10-31): ✅ base Turso (`propnexus-mainnet`,
   2026-10-30) con sus cinco cuentas, ✅ bucket R2, ✅ proyecto de Blockfrost y ✅ el alta de
   `render.mainnet.yaml` (2026-10-31, `stack.md` §8b), con la API de Preprod suspendida, ✅ la
   clave 🔴 y ✅ los secretos en Render: la API arranca con `AnchorPort` en modo `real`. La
   observabilidad reusa los proyectos de Sentry, PostHog y Grafana de Preprod: los planes free
   admiten uno (D-105).
   ✅ El tope por archivo es 200 MB, para los PDF de planos del piloto (D-106).
3. ~~El ensayo: los servicios `-mainnet` contra Preprod con una wallet de ensayo, un proyecto entero.~~
   No queda registro en el repo: el piloto salió directo el 2026-10-31 (ítem 6), y ya no hay nada que
   ensayar.
4. ✅ El runbook de incidentes de mainnet (rollback que no deshace nada on-chain, clave comprometida,
   wallet sin saldo, quién aprueba volver a Preprod) y el comando de detección semanal (plan §4)
   (2026-12-03, [`RUNBOOK-incidentes-mainnet.md`](RUNBOOK-incidentes-mainnet.md)).
5. ✅ Fondear el tramo de la salida, publicar el reference script y reiniciar la API (2026-10-31,
   `stack.md` §8b).
6. ✅ El proyecto de punta a punta (2026-10-31): el piloto, con sus 10 etapas, 48 eventos
   `Confirmed` y cada TXID verificado en un explorador público
   ([`evidencia-m4-fuentes/2-mainnet/`](evidencia-m4-fuentes/2-mainnet/mainnet-deployment.md) y su CSV).

Los ítems 4–6 de esta lista (`SPEC-402`, `SPEC-407`, `SPEC-408`) se adelantaron a la Fase 1, ítem 8.

**Hay dos secuencias escritas para cuando llegue el momento.** La completa de M4 está en
[`RUNBOOK-mainnet-cutover.md`](RUNBOOK-mainnet-cutover.md). La otra, en
[`PLAN-2026-10-05-mainnet-y-fase-2.md`](PLAN-2026-10-05-mainnet-y-fase-2.md): cinco semanas con dos
desarrolladores para mainnet sin recompilar el validador (en vivo el día 22), la Fase 2 entera,
`SPEC-501`–`SPEC-504` y el alta de los pilotos. Su presupuesto, a precios del 2026-10-05: **~$12/mes
de infraestructura recomendada y ~180 ADA entre la salida y los pilotos**. Las ≥120 wallets únicas
de M4 no se alcanzan con un solo firmante (su §6). Es una **propuesta**: no arranca hasta que el
dueño tome las decisiones de su §1, empezando por revertir D-013.

**Por qué junta specs de auditorías distintas.** Los ítems 2 y 3 salen de
`AUDITORIA-2026-09-11-calidad-de-contracts.md`; los ítems 4, 5 y 6, de
`AUDITORIA-2026-09-11-calidad-de-packages.md`. No comparten numeración porque nacieron de auditorías
separadas, pero comparten la misma restricción: todas piden una decisión del dueño que no tiene
sentido apurar para cerrar M3. El resto de las dos series (`SPEC-301`–`SPEC-303`, `SPEC-306`, y todo
lo que no está en esta tabla de `SPEC-401`…`SPEC-412`) ya está resuelto o es pulido sin fecha —
`specs/README.md` lleva el estado real de cada una.

## Orden de trabajo

| # | Qué | Estado |
|---|---|---|
| 1 | **Reset documental**: memoria partida, `CLAUDE.md` con el flujo, `SPEC-014` | hecho |
| 2 | **Borrado + tokens + shadcn/ui + rename D-067** | hecho |
| 3 | **Los ~12 componentes transversales** de M2-D3 | hecho — 36/36 (ver tabla de arriba) |
| 4 | **Los patrones P1–P10** de M2-D4 | **hecho** — 10/10, auditado contra el código el 2026-09-03 |
| 5+ | **Verticales**, en el orden del flujo cross-rol de M2-D1 §6: `evidencia → certificar → liberar` | **hecho** — 53/53 superficies, auditado el 2026-09-03: los 68 endpoints únicos del backlog existen en `apps/api/src/routes`, 74/74 test IDs (`DEV-RELEASE-EXECUTE-002` excluido del conteo por D-070, no deuda) |
| — | `AnchorPort` §C: reconciliación y `verify()` público ([`SPEC-013`](archive/SPEC-013-anchorport.md)) | **hecho** — `reconciliarParaLectura` cableada en cinco routers (D-077) |
| — | **Encender el anclaje real** en la instancia desplegada ([`PLAN-2026-08-31`](archive/PLAN-2026-08-31-anclaje-real.md)) | **hecho 2026-09-03** — primer anclaje real por metadata y por state-thread, los dos confirmados en Preprod. Ver la tabla de `CLAUDE.md` |
| — | Preprod: cuenta Blockfrost + wallet de servicio 🔴 | **hecho 2026-08-31** — wallet fondeada, clave cargada en el dashboard |

Cada vertical trae sus endpoints (con paths scopeados por rol, D-066) y sus test IDs. **El criterio
de corte de una rebanada es que la app quede corriendo y demostrable.**

## Registro de specs

Las specs cerradas viven en [`archive/`](archive/); su fila queda acá como índice. En `specs/` quedan solo las abiertas, las postergadas y los documentos de trabajo de los que sale la evidencia.

| Spec | Título | Estado |
|---|---|---|
| [`SPEC-010`](archive/SPEC-010-superficie-roja.md) | Endurecer la superficie 🔴 | cerrada 2026-08-21 |
| [`SPEC-012`](archive/SPEC-012-segunda-capa-como-middleware.md) | `requireProjectAccess`: la segunda capa como middleware | cerrada 2026-08-23 · **superada por D-088** el 2026-09-04 |
| [`SPEC-013`](archive/SPEC-013-anchorport.md) | `AnchorPort`: conectar el registro con la cadena | **cerrada** — §A, §B y §C. §C (`reconcile()` en lectura, `verify()` público, estados de la UI) cerró con D-077 (`reconciliarParaLectura` cableada en cinco routers) — este archivo lo tenía desactualizado contra §Orden de trabajo, más arriba |
| [`SPEC-014`](archive/SPEC-014-reconstruccion-del-front.md) | Reconstrucción del front desde los entregables | **cerrada 2026-09-11** |
| [`SPEC-015`](archive/SPEC-015-saneamiento-de-la-instrumentacion.md) | Saneamiento de la instrumentación: tests, fixtures, coverage, CI | **cerrada 2026-09-11** — los 7 cambios. El 6 cerró **reformulado**: se parte por concern, no por conteo de líneas (§El ítem 6) |
| [`SPEC-016`](archive/SPEC-016-superficie-del-investor.md) | Superficie del investor (M2-D5 §4) | **cerrada 2026-08-28** |
| [`SPEC-017`](archive/SPEC-017-cobertura-95-en-toda-la-app.md) | 95% de cobertura con unit tests, en toda la app (criterio 2) | **cerrada 2026-09-22, partida en SPEC-018 y SPEC-019** — shared, cardano y contratos cerrados; la API, sobre el 95% de líneas |
| [`SPEC-018`](archive/SPEC-018-cobertura-de-apps-api.md) | Cobertura de `apps/api`: branches ≥95%, el resto ≥98% | **cerrada 2026-09-23** — vara más estricta que el criterio 2, pedida por el dueño. Los seis lotes (A1-A6) más tres `catch` de logging que ninguna tabla de lote traía: las cuatro métricas quedaron en **100%** (branches 839/839). Umbrales de `vitest.config.mts` subidos a 99/99/99/99 |
| [`SPEC-019`](archive/SPEC-019-cobertura-de-apps-web.md) | Cobertura de `apps/web`: las cuatro métricas ≥95%, más CI y evidencia | **cerrada 2026-09-24** — las cuatro métricas en 100% (W1–W9), umbrales del `vitest.config.ts` en 100/100/100/100, `test:coverage` de la raíz corre las cuatro partes TypeScript y CI también. El criterio 2 del SOM cierra ✅ |
| [`SPEC-020`](SPEC-020-servidores-mcp-del-repo.md) | Los servidores MCP del repo: Sentry, Grafana, Context7, Playwright, Render y GitHub en un `.mcp.json`, de solo lectura contra producción | **postergada** — decisión del dueño, 2026-10-05, sin fecha ni disparador · 🟡 |

**Las specs de Milestone 4 se numeran aparte, en `5xx`, y no cuentan entre las abiertas de
arriba porque todavía no son mandato — M3 no está entregado.** Nacen de leer el SOM de M4 contra el
código (`ESTADO-2026-09-22-catalyst-milestone-4.md`), no de una auditoría del código existente,
para tener el terreno mapeado antes de que M4 se vuelva el mandato activo. **El dueño pidió
construirlas el 2026-10-21**, en el orden de su §Orden de ataque: `504`, `502`, `503`, `501`.

| Spec | Título | Estado |
|---|---|---|
| [`SPEC-501`](archive/SPEC-501-panel-de-metricas-del-piloto.md) | Panel de métricas del piloto: los ocho números del criterio 1 | **cerrada 2026-10-21** · 🟢 · `GET /admin/pilot-metrics` + la sección `ADMIN-PILOT-METRICS-005` de `/admin` (D-104). **`uniqueWalletsCount` no se mide**: todo lo firma la wallet de servicio, y es la pregunta 18 del plan de mainnet |
| [`SPEC-502`](archive/SPEC-502-registro-de-disputas.md) | Registro de disputas | **cerrada 2026-10-21** · 🟡 (migración `0014` y guarda nueva por `Dispute`) · `disputeRate` por release (D-104) |
| [`SPEC-503`](archive/SPEC-503-encuesta-nps-del-buyer.md) | Encuesta NPS del buyer | **cerrada 2026-10-21 en la API** · 🟡 (migración `0015`, ruta sin sesión) · la dispara la primera liberación (D-104). Se responde en `/survey/$token` (`INV-SURVEY-NPS-001`, D-104): ningún entregable la dibuja, se arma con componentes de M2-D3. Probado de punta a punta en un navegador local el 2026-10-21 (liberación → notificación → respuesta → NPS en `/admin`). El camino feliz en e2e, con la encuesta que siembra el seed local (dueño, 2026-10-22): solo el local, porque en producción sumaría una respuesta inventada al NPS del piloto |
| [`SPEC-504`](archive/SPEC-504-completitud-de-documentacion.md) | Completitud de documentación por unidad | **cerrada 2026-10-21** · 🟢 · `GET /admin/document-completeness`, el primer procedimiento del módulo `metricas` |

**La serie `6xx` es el refactor estructural post-M3**, y por la misma razón tampoco cuenta entre las
abiertas. Nace de una revisión de arquitectura de `apps/web` y `apps/api` hecha el 2026-09-30,
medida contra producción:
[`PROPUESTA-2026-09-30-refactor-post-m3.md`](PROPUESTA-2026-09-30-refactor-post-m3.md). **A pedido
del dueño, reabre tres decisiones que resultaron ser una sola** (§Decisiones reabiertas de la
propuesta): la invariante 3 de `SPEC-212` (guards en Express) → `607`; partir los routers grandes
por concepto, que `SPEC-015` §6 ya pedía y el costo de Express frenaba → `608`; y el cliente oRPC que
`SPEC-111` descartó → `609`. Las tres se apoyan en experimentos descartables sobre oRPC 1.15.2,
hechos el mismo día.

| Spec | Título | Estado |
|---|---|---|
| [`SPEC-601`](archive/SPEC-601-el-guard-de-rol-vive-en-el-router.md) | El guard de rol vive en el router: `beforeLoad` por prefijo y `me` cacheado. Se van 40 `useRoleGuard` y 63 `enabled: ready` | **cerrada 2026-10-02** · 🟡 |
| [`SPEC-602`](archive/SPEC-602-los-datos-arrancan-con-la-ruta.md) | Loaders que precargan (`prefetchQuery`, sin `await`) y `staleTime` por defecto, sin tocar los estados de carga de `SPEC-110` | **absorbida 2026-10-02** por `614` (Pasos 1 y 2, desde 2026-10-06); `615`/`616` convierten los loaders a Suspense |
| [`SPEC-603`](archive/SPEC-603-la-api-y-la-base-en-la-misma-region.md) | La API (Oregon) y Turso (us-east-1) en la misma región: cada viaje a la base cuesta ~90–120 ms medidos | **cerrada 2026-10-06** · 🟡 · opción B: producción en `propnexus-west` (`aws-us-west-2`), revisado contra `turso db list` el 2026-10-22. Las bases que sobran, en la fila *Base* de [`stack.md`](stack.md) |
| [`SPEC-604`](archive/SPEC-604-la-capa-de-datos-sale-de-los-routers.md) | Las lecturas repetidas salen de los routers (`Stage`: 20 queries en 10 routers) | **absorbida 2026-10-02** por `615`/`616` |
| [`SPEC-605`](SPEC-605-la-cadena-fuera-del-camino-de-la-request.md) | Anclar y reconciliar fuera de la request (outbox + worker) | **condicional**: contradice D-077; tiene disparadores escritos |
| [`SPEC-606`](SPEC-606-la-sesion-por-pestana.md) | La sesión: por pestaña, legible por JS, y un logout que el servidor no se entera | **cerrada 2026-12-28**: opción B, D-114 (`SES-1`) |
| [`SPEC-607`](SPEC-607-una-sola-capa-de-api.md) | Una sola capa de API: el contrato en `shared` y los guards como `meta` del procedimiento, con la `MATRIZ` de `route-guards.test.ts` intacta. Express queda como carcasa | **Fase 2** · A2 ✅ 2026-10-07; mover cada vertical sigue en A3/A4 (`615`/`616`) y borrar la forma vieja en A5 (`617`) · 🟡 · D-102 |
| [`SPEC-608`](archive/SPEC-608-los-archivos-por-concepto.md) | Los archivos de la API por concepto, no por prefijo (`investor.routes.ts` mezcla 6 conceptos) | **absorbida 2026-10-02** por `615`/`616` |
| [`SPEC-609`](SPEC-609-el-cliente-sale-del-contrato.md) | El cliente de la web sale del contrato: `OpenAPILink` + contrato minificado + `Serialized`, con `port.ts` como fachada (324 `spyOn` intactos) | **Fase 2, W2** · infraestructura ✅ 2026-10-07; los métodos, con cada vertical en A3/A4: los 9 del dossier ✅ 2026-10-22 (W3); el cliente baja con `import()` y no entra al JS inicial · 🟢 · D-102 |
| [`SPEC-610`](archive/SPEC-610-menos-viajes-a-la-base-por-request.md) | Menos viajes a la base por request: la autorización en una consulta, `User` en paralelo, `batch` para mutación + audit. Sin cambiar la API | **cerrada 2026-10-02** · 🟡 |
| [`SPEC-611`](SPEC-611-la-migracion-fase-2.md) | **La migración (Fase 2)**: los pasos A0–A5 y W2–W5, su orden, su acople, la regla de salida y las decisiones que pide | el índice de la Fase 2 · D-102 |
| [`SPEC-612`](archive/SPEC-612-la-api-en-esm-y-el-entorno-en-un-lugar.md) | A0: la API en ESM y el entorno en `platform/config.ts`, sin cambio de comportamiento | **Fase 2, A0** · ✅ 2026-10-07 · 🟡 |
| [`SPEC-613`](SPEC-613-los-cimientos-de-los-modulos.md) | A1: `ErrorCode`, IDs con marca, `Result`, `audit(trx)`, `notify(trx)`, `anclarConReclamo`, el esquema contra los tipos | **Fase 2** · A1 ✅ 2026-10-07 · 🟡 · `notify` atómico ✅ 2026-10-07. Los IDs con marca se adoptan con cada módulo (`615`/`616`) |
| [`SPEC-614`](archive/SPEC-614-la-fabrica-de-queries.md) | W2: la fábrica de queries por entidad, invalidar por entidad, `staleTime` y una sola `claveDeError` (Paso 1); un loader con `prefetchQuery` por ruta, por rol (Paso 2) | **Fase 2, W2** · ✅ 2026-10-06 · 🟢 |
| [`SPEC-615`](SPEC-615-el-piloto-dossier.md) | A3 + W3: el piloto `dossier` de punta a punta, con su regla de salida | **Fase 2** · A3 hecho 2026-10-07, W3 hecho 2026-10-22; la regla de salida, leída por el dueño el 2026-12-01: sigue · 🟡 |
| [`SPEC-616`](SPEC-616-el-resto-modulo-por-modulo.md) | A4 + W4: los 7 módulos restantes con las pantallas de su rol, el `error` de 22 pantallas y dos bugs de UX | **Fase 2** · **suspendida el 2026-12-02 (D-108)** después de `notification` · 🟡/🟢 |
| [`SPEC-617`](SPEC-617-una-sola-forma.md) | A5 + W5: se borra la forma vieja y Biome impide que vuelva | **Fase 2** · sin empezar · **suspendida el 2026-12-02 (D-108)**: la reemplaza R3 del stack nuevo · 🟡 |
| [`SPEC-618`](archive/SPEC-618-las-transacciones-interactivas-y-sqlite-busy.md) | Las seis transacciones interactivas, que con dos pedidos a la vez dan `SQLITE_BUSY`: medir contra Turso, pasarlas a `enLote` o a escrituras condicionales, y un test de concurrencia por ruta | **✅ 2026-10-07** · 🟡 · contra Turso no hay `SQLITE_BUSY` (encola); las seis rutas, sin transacción interactiva · nace en `SPEC-613` |
| [`SPEC-701`](SPEC-701-el-mcp-de-la-app.md) | El MCP de la app: un usuario autenticado le da órdenes a su agente. 28 objeciones y un plan R0–R8 que las mitiga antes de exponer nada (clase por procedimiento fail-closed, idempotencia, cuota de anclajes, tokens de agente, canal en el audit, `/mcp` generado del contrato) | **R0 ✅ 2026-12-01** (D-107: tokens primero, developer, también mainnet; datos personales: se minimizan y el developer se hace cargo, con abogado antes de mainnet) · **R2 ✅ 2026-12-01** (`clase-de-agente.test.ts`: toda ruta declara su clase; 5 `ancla`) · **R4 ✅ 2026-12-01 en el alta** (`cuota-de-anclajes.test.ts`; el limitador por usuario va con R7) · **R3 ✅ 2026-12-02** (P1, idempotencia en las tres altas) · **R5 ✅ 2026-12-02** (P4, tokens `pnx_` sobre `apiKey`) · **R6 ✅ 2026-12-01** (`respuesta-de-agente.test.ts`: todo campo de texto expuesto tiene trato) · **R7**: P0 ✅ 2026-12-02 (el SDK oficial) y P2 ✅ 2026-12-03 (el catálogo); falta P3, `/mcp` · **R8** es P5, que espera a P3 (§En paralelo, camino 1) · 🟡 (tokens 🔴). Serie `7xx`: agentes. No es `SPEC-020` |
| [`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md) | R0 del stack nuevo, la parte de HttpApi: versiones reales, el dossier y la subida de 200 MB en HttpApi (montado en Express y solo), arranque y peso en el navegador. Con el código del spike en un anexo | **hecha 2026-12-01** · falta lo de Render y los ítems 6 y 8 del R0 (el 7, en `SPEC-801`). Serie `8xx`: el stack nuevo |
| [`SPEC-801`](SPEC-801-b0-el-spike-de-better-auth.md) | B0 (y el ítem 7 del R0): Better Auth 1.7.29 sobre una copia de la base, con `User` mapeada, bcrypt propio, `admin` con los cinco roles, `bearer` y `apiKey` contra D5. Con el script en un anexo | **hecha 2026-12-02** · D5 = `apiKey`; lo que B2 y P4 llevan, en su §Lo que B2 y P4 llevan de acá |
| [`SPEC-802`](SPEC-802-e3-el-httpapi-delante-de-express.md) | E3: el HttpApi de Effect montado delante de Express, el contrato en `@plataforma/shared/http-api`, el middleware de seguridad sobre la regla de D-088 y el primer endpoint real (`GET /notary/dossiers/:id`) | **hecha 2026-12-04** · `maxFileSize` espera a E5 |
| [`SPEC-803`](SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) | E4: los módulos sin estado al HttpApi, de a un corte por commit (las lecturas, las mutaciones con cuerpo, lo que no es JSON o va sin sesión) | **en curso** · las lecturas de `dossier`, hechas |
| [`SPEC-804`](SPEC-804-las-esperas-y-los-reintentos-con-effect.md) | Las esperas y los reintentos de la API con Effect: qué hay, qué se pasó (el plazo de las lecturas, el reenvío, la hora del bloque) y qué no conviene pasar | **hecha 2026-12-28** · 🟡 · quedan `EFF-LOTE` y `EFF-CONF`, en `CLAUDE.md` §Pendiente |
| [`SPEC-901`](SPEC-901-firmantes-pesos-y-plazos-en-el-validador.md) | La devolución de M4: un validador v2 con firmantes M-de-N, peso y plazo por stage (el respaldo firma después del plazo), v1 y v2 conviviendo, el avance ponderado y la evidencia con firma verificada (`EVIDENCE_UNSIGNED`) | **abierta 2026-12-04** · D-112 · 🟡 (F4 🔴). Serie `9xx`: la devolución de M4 |
| [`SPEC-902`](SPEC-902-la-devolucion-de-m4-completa.md) | La devolución de M4 llevada hasta la persona que firma: 24 decisiones contra el texto de los cuatro milestones, y las fases G0 a G5 (firmantes con su wallet, porcentajes que se usan, plazos con aviso, una firma por acto) | **máxima prioridad** · abierta 2026-12-18 · D-113 · 🟡/🔴 · el estado, en `ROADMAP.md` |

**El orden de la serie `6xx` lo reemplaza [`AUDITORIA-2026-10-01-arquitectura-api-y-web.md`](AUDITORIA-2026-10-01-arquitectura-api-y-web.md)
§9** (dueño, 2026-10-01): una Fase 1 que emprolija la app como está (`601` con armazón en el layout,
`603`, `402` adelantada, `407`/`408`, los bugs de su §1 y el ciclo del dossier rechazado) y una Fase 2
que migra `apps/api` y `apps/web` módulo por módulo, con `dossier` de piloto. `602`, `604`, `607`,
`608` y `609` salen de la Fase 1: lo que hacen lo hace la migración. **La Fase 2 quedó escrita como
spec el 2026-10-02** ([`SPEC-611`](SPEC-611-la-migracion-fase-2.md), D-102): `607` es A2, `609` es la
mitad de W2, y `602`, `604` y `608` se disolvieron en `614`–`616`.

Los planes fechados no llevan número: [`PLAN-2026-08-31-anclaje-real.md`](archive/PLAN-2026-08-31-anclaje-real.md)
fue la secuencia operativa para pasar la instancia desplegada a `ANCHOR_MODE=real` (cerrada el
2026-09-03), y [`PLAN-2026-09-04-guard-unico.md`](archive/PLAN-2026-09-04-guard-unico.md) unificó los tres guards de
autorización en uno de campos obligatorios (**cerrado el 2026-09-04**, D-088: las 87 rutas montadas
declaran su regla con `authorize`).

**La numeración no se recicla.** `SPEC-008`, `SPEC-011` y los planes anteriores están en
[`archive/`](archive/): describen trabajo cerrado o código que se borró.

### Las cuatro series de pulido — abiertas el 2026-09-11

Salen de las cuatro auditorías del 2026-09-11 y **se numeran aparte a propósito**: la serie **1xx** es
[`AUDITORIA-…-calidad-del-frente.md`](archive/AUDITORIA-2026-09-11-calidad-del-frente.md), la **2xx** es
[`AUDITORIA-…-calidad-del-backend.md`](archive/AUDITORIA-2026-09-11-calidad-del-backend.md), la **3xx** es
[`AUDITORIA-…-calidad-de-contracts.md`](archive/AUDITORIA-2026-09-11-calidad-de-contracts.md) y la **4xx** es
[`AUDITORIA-…-calidad-de-packages.md`](archive/AUDITORIA-2026-09-11-calidad-de-packages.md), una spec por
hallazgo salvo donde partirlos habría sido artificial. **Cada una es independiente y se puede tomar
sola**; las dependencias, donde existen, están escritas en la spec.

**Nada de esto bloquea el Milestone 3**: ninguna toca los 16 criterios del SOM. Las excepciones en
importancia fueron tres, y las tres están **cerradas**. `SPEC-201` y `SPEC-202` no eran pulido sino
corrupción de datos reproducida —repararlas después habría sido SQL a mano contra producción, como
las migraciones 0004 y 0005— y `SPEC-301` tampoco: `contracts/CLAUDE.md` afirmaba una garantía que
el validador no daba (un thread token por stage), y el backend tenía un camino construido para
acuñar dos. La parte urgente de `SPEC-301` se cerró sin tocar el script; la de fondo —el validador
mismo— era `SPEC-305`, que el dueño cerró sin hacer (D-105).

**Tres estados.** **Cerrada**: hecha y verificada. **Postergada**: decidida a propósito, con su razón escrita en la fila, y todavía no hecha o no del todo verificada — no es trabajo olvidado ni pendiente de la próxima tanda. **Abierta**: lista para tomarse ahora. Hoy hay **una abierta** (`112`, a la que solo le queda la pasada manual con VoiceOver). `304` y `305`, que esperaban a mainnet, se cerraron por decisión el 2026-10-23 (D-105). `402`, `407` y `408` se adelantaron a la Fase 1, ítem 8. `219` se cerró el 2026-09-21: el Paso 0 midió cero duplicados en producción y no hizo falta postergar nada. `104` se cerró el 2026-09-22: tenía código y tests automatizados hechos desde el 2026-09-19, y lo único pendiente —la pasada manual con VoiceOver— se separó a [`SPEC-112`](SPEC-112-pasada-de-accesibilidad-con-voiceover.md), que la hereda y la amplía a accesibilidad en general. `112` nace **abierta**, sin fecha: no cuenta como postergada porque nunca tuvo una condición previa que esperar, solo disponibilidad, y no está tomada porque nadie la empezó todavía.

| Spec | Título | Hallazgo | Estado |
|---|---|---|---|
| [`SPEC-101`](archive/SPEC-101-escala-de-iconos-y-su-guardia.md) | La escala de íconos vuelve a la de M2-D3, y esta vez con guardia | F-01 | **cerrada 2026-09-18** |
| [`SPEC-102`](archive/SPEC-102-dialog-adaptado.md) | `ui/dialog.tsx`: adaptar el primitivo de los 11 modales | F-02 | **cerrada 2026-09-18** |
| [`SPEC-103`](archive/SPEC-103-el-armazon-que-no-anuncia.md) | El armazón no anuncia dónde estás: `lang`, `title`, `aria-current`, el contador | F-04·05·06·07 | **cerrada 2026-09-18** |
| [`SPEC-104`](archive/SPEC-104-live-regions.md) | Anunciar lo que cambia: las live regions que la app no tiene | F-03 | **cerrada 2026-09-22** — código y tests automatizados hechos desde 2026-09-19; la pasada manual con VoiceOver que le quedaba se separó a `SPEC-112`, que no es la misma spec (accesibilidad en general, no solo live regions) |
| [`SPEC-105`](archive/SPEC-105-controles-que-no-son-controles.md) | Tres cosas que son controles y no se comportan como tales | F-08·09·12 | **cerrada 2026-09-19** |
| [`SPEC-106`](archive/SPEC-106-el-pill-estirado-y-el-fondo-de-la-cola.md) | El pill estirado y el fondo de la cola del escribano | F-10·11 | **cerrada 2026-09-19** — verificado contra las 10 apariciones de `StatusPill`, no solo las 5 nombradas |
| [`SPEC-107`](archive/SPEC-107-claves-de-traduccion-tipadas.md) | Los 23 `as never` que apagan el chequeo del diccionario | F-14 | **cerrada 2026-09-19** — 21 sin cast (unión ya existía), 2 con `tDinamico` explícito |
| [`SPEC-108`](archive/SPEC-108-higiene-de-componentes.md) | Higiene: el shell de card repetido, el hook disfrazado, la prop que se ignora | F-15·16·17 | **cerrada 2026-09-19** |
| [`SPEC-109`](archive/SPEC-109-tipos-de-respuesta-desde-shared.md) | `api/types.ts`: cerrar la garantía de "drift imposible" | F-13 | **cerrada 2026-09-19** 🟡 — encontró un bug real (avance 0% en `/developer/project/:id`) verificado con Claude en Chrome |
| [`SPEC-110`](archive/SPEC-110-estado-de-carga.md) | 30 de 42 rutas muestran el empty-state mientras cargan | F-18 | **cerrada 2026-09-19** — 24 sitios reales (20 rutas + 2 componentes compartidos no nombrados por la auditoría + 2 con isPending mal apuntado), verificado con Claude en Chrome |
| [`SPEC-111`](archive/SPEC-111-callsites-de-apps-web-al-cliente-orpc.md) | `ApiPort` contra el contrato: cuerpos tipados desde `shared` y un test que impide el drift | anexo (nace de `SPEC-212`) | **cerrada 2026-09-20** — reescrita tras medir: cliente oRPC (B) y tipos desde el OpenAPI (C) descartados; el test encontró un bug real (`downloadEvidence` sin `API_BASE`) · **la opción B se reabre en [`SPEC-609`](SPEC-609-el-cliente-sale-del-contrato.md)** (2026-09-30), con las tres objeciones contrastadas |
| [`SPEC-112`](SPEC-112-pasada-de-accesibilidad-con-voiceover.md) | Accesibilidad: las tres capas automatizadas (Biome `a11y`, Vitest+`axe-core`, Playwright+`@axe-core/playwright`) + la pasada manual con VoiceOver | anexo (nace de separar `SPEC-104`) | **abierta** — capas 1-3 **hechas el 2026-09-28** (`test:a11y` + `e2e/a11y.spec.ts`, las dos probadas en rojo con una mutación) y **en verde con el registro de hallazgos vacío**: lo que encontraron salió a `SPEC-113` y `SPEC-114`, que cerraron el mismo día. La capa 4 (VoiceOver automatizado con Guidepup) se intentó el mismo día y **se descartó como limitación de la máquina** (decisión del dueño): macOS 15 pide Acceso total al disco para el último paso. **Queda solo la pasada manual con VoiceOver**, con el checklist de su §5 |
| [`SPEC-113`](archive/SPEC-113-el-contraste-de-los-tokens-de-m2-d3.md) | El contraste de los tokens de M2-D3 no llega a la vara que M2-D3 mismo fija | anexo (nace de `SPEC-112` §3) | **cerrada 2026-09-28** — decisión del dueño, **D-098**: seis tokens de color (los tres de los pills, `text-muted`, `people`, `danger`) oscurecidos lo mínimo para pasar 4.5:1 en todos sus fondos reales; rellenos `-light` intactos. `styles.test.ts` recalcula los contrastes. Verificado con axe en el navegador, 10/10 |
| [`SPEC-114`](archive/SPEC-114-nombres-encabezados-y-landmarks.md) | Lo que un lector de pantalla no puede nombrar ni ubicar | anexo (nace de `SPEC-112` §2-3) | **cerrada 2026-09-28** — los seis, más una séptima barra de progreso sin nombre en `/developer/progress` que apareció al borrar su fila del registro. El favorito sin etiqueta ahora no compila |
| [`SPEC-201`](archive/SPEC-201-aceptar-invitacion-atomico.md) | Aceptar una invitación deja de poder sacarle la unidad a quien ya la compró | B-01 | **cerrada 2026-09-18** |
| [`SPEC-202`](archive/SPEC-202-un-dossier-por-unidad.md) | Una unidad, un dossier: el índice único que falta | B-02 | **cerrada 2026-09-18** 🟡 |
| [`SPEC-203`](archive/SPEC-203-migraciones-atomicas.md) | Una migración que se corta a la mitad tiene que poder volver | B-03 | **cerrada 2026-09-18** 🟡 |
| [`SPEC-204`](archive/SPEC-204-openapi-url-y-descripcion.md) | El OpenAPI publicado apunta a una URL que no existe | B-04 | **cerrada 2026-09-18** |
| [`SPEC-205`](archive/SPEC-205-dos-invariantes-que-hoy-sostiene-el-cliente.md) | Dos invariantes que hoy sostiene la buena fe del cliente | B-05·07 | **cerrada 2026-09-19** — las dos carreras reproducidas en rojo antes del fix |
| [`SPEC-206`](archive/SPEC-206-un-solo-anclaje-por-commitment.md) | El anclaje por commitment está escrito dos veces, y ya divergieron | B-08 | **cerrada 2026-09-18** 🟡 |
| [`SPEC-207`](archive/SPEC-207-audit-log-tipado.md) | El audit log se escribe con strings sueltos y se filtra con un mapeo cerrado | B-09 | **cerrada 2026-09-18** |
| [`SPEC-208`](archive/SPEC-208-tipos-que-dicen-la-verdad.md) | Que los tipos de `apps/api` digan la verdad | B-12·10 | **cerrada 2026-09-19** — de paso, un bug latente en `notary.routes.ts` (cursor comparado contra `Date` sobre columna ahora `number`) |
| [`SPEC-209`](archive/SPEC-209-dos-queries-que-la-base-puede-hacer.md) | Dos cosas que hoy hace el proceso y puede hacer la base | B-13·14 | **cerrada 2026-09-18** |
| [`SPEC-210`](archive/SPEC-210-borrar-evidencia-anclada.md) | Borrar evidencia anclada corta el vínculo y devuelve el error equivocado | B-15 | **cerrada 2026-09-18** |
| [`SPEC-211`](archive/SPEC-211-limite-de-tasa-en-la-ruta-publica.md) | La otra ruta sin sesión no tiene límite de tasa | B-11 | **cerrada 2026-09-18** 🟡 |
| [`SPEC-212`](archive/SPEC-212-contrato-en-la-firma-de-la-ruta.md) | El contrato en la firma de la ruta, con oRPC (D-066) — §A notary, §B certifier, §C investor, §D developer | B-06 | **cerrada 2026-09-20 — las cuatro sub-partes**: 45 de las 46 rutas de D-066 son procedimientos oRPC 1.15.2, con cliente tipado probado contra el servidor real y el interceptor de Sentry implementado. **La 46 (`POST …/stages/:stageId/evidence`, multipart) queda con Multer a propósito y pasa a [`SPEC-218`](archive/SPEC-218-subida-de-evidencia-por-lote.md)**, que la endurece. Su validación de texto ya corre por `call()` de oRPC (mismo 400 que las otras 45) · **su invariante 3 (guards en Express) se reabre en [`SPEC-607`](SPEC-607-una-sola-capa-de-api.md)** (2026-09-30) |
| [`SPEC-213`](archive/SPEC-213-un-bundle-por-stage.md) | `EvidenceBundle` duplicado por stage: medir antes de decidir | anexo | **cerrada 2026-09-19** 🟡 — invariante corregida en el camino: no "máximo un bundle", sino `UNIQUE(stageId, commitmentHash)` + `ultimoBundlePorStage` en los 3 leftJoin |
| [`SPEC-214`](archive/SPEC-214-telemetria-con-blocktimestamp.md) | La telemetría del criterio 9 mide lo que tardó alguien en volver a leer | anexo | **cerrada 2026-09-18** |
| [`SPEC-215`](archive/SPEC-215-seed-idempotente.md) | `pnpm db:seed` revienta sobre una base ya sembrada | anexo | **cerrada 2026-09-18** |
| [`SPEC-216`](archive/SPEC-216-orpc-en-los-11-routers-restantes.md) | Extender oRPC a los routers cross-cutting/admin: 38 rutas mecánicas | anexo (nace de `SPEC-212`) | **cerrada 2026-09-20 — las 38 rutas migradas.** Cuatro commits: §E1 (`profile`+`notifications`) + §E2 (`auth`+`public`); §E3 (`audit`+`contracts`) + §E5 (`stages`); §E6 (`projects`+`projects-obra`) + §E7 (`evidence`, 7 de 8; la 8ª cerró con `SPEC-217`) — agrupadas porque ninguna toca superficie 🔴, sin romper el aislamiento que la spec pide para §E4; y §E4 sola (`users`, 🔴 bcrypt), última y aparte, como pedía la spec. Mismo patrón que `SPEC-212` §A-§D en las seis: cliente tipado probado contra el servidor real (`test/orpc-client-*.test.ts`, uno por archivo migrado), `REQUEST_SCHEMAS`/`RESPONSE_SCHEMAS` sin ninguna de las entradas de los 11 routers. `auth.routes.ts` es el primer router con un contexto mixto (`AuthContext` con `user` opcional) — tipa con un solo `$context`. `stages.routes.ts` concentra cinco `.errors()` con nombre y `contracts.routes.ts` es la primera vez que se migra una ruta con la regla disyuntiva `{ alguna: [...] }` delante — `authorize` la resuelve en Express antes de que oRPC vea la request. `projects.routes.ts` envuelve tres inserciones contra restricciones únicas/FK en `relanzarRestriccionComoOrpc` (dos sin test hoy); `projects-obra.routes.ts` traduce los cuatro códigos de `retryStageMint` a errores con nombre; `evidence.routes.ts` repite el 200/201 idempotente de `POST /:id/anchor` y declara `EVIDENCE_ANCHORED` — `GET /:id/download` se queda con Express llano, es `SPEC-217`. Dos tests de `auth.test.ts` se actualizaron para el nuevo shape de error (`ORPCError.toJSON()`, no `error.flatten()`) — el mismo cambio que ya habían aceptado las 45 rutas de `SPEC-212`. Auditadas las 39 rutas de los 11 routers una por una; 38 repiten patrones ya probados en `SPEC-212` §A-§D sin nada nuevo. La única excepción, `GET /evidence/:id/download`, se separó a `SPEC-217` |
| [`SPEC-217`](archive/SPEC-217-el-streaming-de-download-necesita-su-propia-investigacion.md) | `GET /evidence/:id/download`: streaming real con oRPC | anexo (nace de `SPEC-216`) | **cerrada 2026-09-20 — implementada.** `downloadEvidenceProcedure` (`evidence.routes.ts`) devuelve `Readable.toWeb(storage.read(...))` con `outputStructure: "detailed"` y los headers del registro; `evidence` queda con las 8 rutas en oRPC. Test de bytes contra archivos reales en disco (6 MB, primer chunk antes del fin) y del error a mitad de stream en `test/spec-217-download-streaming.test.ts`. Un `ReadableStream` web como output, con `outputStructure: "detailed"`, pasa sin bufferear por las tres capas de oRPC (codec → adaptador Node → `sendStandardResponse`) — confirmado leyendo el código fuente de las tres y con un smoke test de 5MB, bytes idénticos. De paso cierra un defecto latente: el `.pipe(res)` de hoy no maneja `'error'` a mitad de stream, el de oRPC sí |
| [`SPEC-218`](archive/SPEC-218-subida-de-evidencia-por-lote.md) | La subida de evidencia por lote, validada en los dos lados | anexo (nace del cierre de `SPEC-212`) | **cerrada 2026-09-20** 🟡 — subida por lote (tope 10) validada en front y back con las mismas reglas de `packages/shared`; repetidos y tipos inválidos rechazados por archivo sin fallar el lote; una notificación por lote. Encontró dos cosas que el diseño no veía: el rechazo temprano corta la conexión (`ECONNRESET`) y el front no puede importar valores de `shared` (CJS) — la cazó el e2e |
| [`SPEC-219`](archive/SPEC-219-evidence-hash-unico-por-stage.md) | `UNIQUE (stageId, sha256Hash)` en `Evidence`: la restricción detrás de la regla de `SPEC-218` | anexo (nace de `SPEC-218`) | **cerrada 2026-09-21** 🟡 — Paso 0 midió 0 duplicados sobre las 35 evidencias reales de Turso (`turso db shell propnexus`); migración `0009` aplicada y verificada dos veces contra copias exportadas de la base real (`turso db export`), incluida la idempotencia. `developer-evidencia.routes.ts` captura la carrera específica (`SQLITE_CONSTRAINT_UNIQUE` + el `message` de este índice) y responde `409 EVIDENCE_ALREADY_IN_STAGE` para el pedido entero — no vía `CONSTRAINT_ERRORS`, que mapea por código SQLite genérico y hubiera dado el mismo `RESOURCE_ALREADY_EXISTS` que cualquier otro `UNIQUE`. Test de la carrera real por HTTP (`Promise.all`, dos pedidos concurrentes) en `evidence-upload.test.ts`, más 4 casos a nivel de índice en `test/spec-219-evidence-hash-unico.test.ts` |
| [`SPEC-220`](archive/SPEC-220-el-perfil-del-desarrollador.md) | El perfil de la organización desarrolladora — capturas 59-60, la única superficie que M2-D2 diseña y M2-D5 nunca listó | anexo (nace de auditar el catálogo de capturas contra las rutas) | **cerrada 2026-09-21** 🟡 — migración `0010` (tabla `Organization` + `Project.organizationId`, aditiva y sin backfill), `GET /projects/:id/developer` con las cuatro estadísticas **derivadas** del registro, y la pantalla ensamblada con `StatCard` y `ProjectCard` ya existentes. **Sin rating (D-094)**: la captura lo muestra y la plataforma no puede sostenerlo (D-026), mismo criterio que D-070 con el botón de liberar pagos. `check-testids.mjs` ganó una tercera categoría, `FUERA_DEL_BACKLOG`, porque sus test IDs no pueden salir de un entregable que no la menciona |
| [`SPEC-221`](archive/SPEC-221-el-admin-invita-al-certifier.md) | El admin invita al certifier a un proyecto, y el admin entra a todo desde la web | anexo (nace preparando el video: sumar el certifier a un proyecto nuevo solo se podía por consola) | **cerrada 2026-09-21** 🟡 — **D-095**: el admin es la salvaguarda y pasa por cualquier guard de rol, con landing en `/admin`. Migración `0011` (tabla `CertifierInvitation`, aditiva), 5 endpoints, invitaciones pendientes en el panel del certifier; aceptar crea la membresía `verifier`, igual que el buyer con la suya. Sin anclaje: el registro es el audit log |
| [`SPEC-222`](SPEC-222-la-pwa-que-d-065-decidio.md) | La PWA que D-065 decidió: manifest real, íconos de la marca, service worker escrito a mano que nunca cachea la API | anexo (nace revisando el guion del video: su Anexo B reportaba la contradicción con `CLAUDE.md`) | **postergada** 🟡 — implementada en la rama `spec-222-pwa`; se mergea después de entregar M3 (ver Fase 1, ítem 9) |
| [`SPEC-301`](archive/SPEC-301-unicidad-del-hilo-no-depende-de-la-base.md) | La unicidad del hilo deja de depender de la base | C-01 (1·2) | **cerrada 2026-09-18** 🟡 · no era pulido |
| [`SPEC-302`](archive/SPEC-302-el-burn-queda-fijado-por-un-test.md) | "No hay burn" pasa de argumento a evidencia | C-03 | **cerrada 2026-09-18** |
| [`SPEC-303`](archive/SPEC-303-que-sostiene-la-igualdad-de-valor.md) | Escribir qué sostiene la igualdad de valor en el `spend` | C-05 | **cerrada 2026-09-18** |
| [`SPEC-304`](archive/SPEC-304-la-clave-del-admin-no-se-puede-rotar.md) | La clave del `admin` es irreemplazable por construcción | C-02 | **cerrada 2026-10-23**, por decisión del dueño: la clave queda simple (D-105) |
| [`SPEC-305`](archive/SPEC-305-el-proximo-cambio-de-script-hash.md) | El próximo cambio de script hash: unicidad on-chain y el tope de `evidence_root` | C-01 (3)·C-04 | **cerrada 2026-10-23**, por decisión del dueño: no se hace ninguna de las dos partes (D-105) |
| [`SPEC-306`](archive/SPEC-306-property-tests-sobre-la-evolucion-del-datum.md) | Una propiedad sobre `valid_datum_evolution` | C-06 | **cerrada 2026-09-18** |
| [`SPEC-401`](archive/SPEC-401-dos-campos-del-contrato-mas-flojos-que-la-realidad.md) | Dos campos del contrato declarados más flojos que la realidad | P-01·02 | **cerrada 2026-09-20** |
| [`SPEC-402`](archive/SPEC-402-los-hashes-y-txid-tienen-forma.md) | Los 36 hashes y TXID del contrato tienen forma | P-03 | **cerrada 2026-10-02** — eran 41 campos; encontró un `commitment: ""` en la fila del evento al completar una etapa no crítica sin evidencia (ahora `null`). Producción, medida: cero filas fuera de forma |
| [`SPEC-403`](archive/SPEC-403-el-authoritative-del-multipart.md) | El `authoritative` del multipart solo entiende el literal `"true"` | P-04 | **cerrada 2026-09-19** |
| [`SPEC-404`](archive/SPEC-404-las-funciones-puras-validan-las-dos-direcciones.md) | Las funciones puras validan las dos direcciones, y `MerkleStep` se declara una vez | P-05·06 | **cerrada 2026-09-19** |
| [`SPEC-405`](archive/SPEC-405-higiene-de-shared.md) | Higiene de `shared`: el idioma, dos tipos, y un comentario al revés | P-07 | **cerrada 2026-09-19** |
| [`SPEC-406`](archive/SPEC-406-el-simulador-no-olvida-lo-que-confirmo.md) | El simulador deja de olvidar lo que confirmó al reiniciarse | C-01 | **cerrada 2026-09-20** 🟡 |
| [`SPEC-407`](archive/SPEC-407-el-outputref-se-busca-no-se-supone.md) | El `outputRef` del recibo se busca, no se supone | C-02 | **cerrada 2026-10-02** 🟡 — con el hilo fuera del índice 0, el código anterior devolvía el vuelto de la wallet sin que fallara nada; ahora el recibo sale de la salida que lleva el token, o la operación lanza |
| [`SPEC-408`](archive/SPEC-408-lo-que-vuelve-de-la-cadena-se-valida.md) | Lo que vuelve de la cadena se valida, por las dos puertas | C-03 | **cerrada 2026-10-02** 🟡 — `verify()` le daba un `AnchorProof` a cualquier pago al script con un datum armado a mano; ahora exige el token `policyId + stageRef` del datum, sin cambiar la firma del puerto |
| [`SPEC-409`](archive/SPEC-409-verify-devuelve-el-timestamp-del-bloque.md) | `verify()` devuelve el timestamp del bloque, que ya sabe leer | C-04 | **cerrada 2026-09-20** |
| [`SPEC-410`](archive/SPEC-410-tres-asperezas-del-adaptador.md) | Tres asperezas del adaptador: `canonical()`, un `parseInt` y un `fetch` | C-05 | **cerrada 2026-09-20** |
| [`SPEC-411`](archive/SPEC-411-lucid-se-carga-solo-si-hace-falta.md) | Lucid se carga solo si hace falta: 2 s y 121 MB por proceso | T-01 | **cerrada 2026-09-20** — 296s→119s de import en la suite de apps/api, medido |
| [`SPEC-412`](archive/SPEC-412-el-constructor-de-diez-parametros.md) | El constructor de diez parámetros posicionales | T-02 | **cerrada 2026-09-20** |

**Orden sugerido, si se toman en tanda.** Cada auditoría trae el suyo y estas specs lo respetan:
`201` → `202` → `203` → `204` → `205` → `206`+`207` → el pulido (`208`…`211`) → `212`; y del frente
`101` → `102` → `103`+`104` → `105`+`106` → `107`+`108` → `109`+`110`. **No es una dependencia**: es
daño evitado sobre línea tocada.

**La serie 3xx está cerrada entera.** `301`, `302`, `303` y `306` no cambian el script hash y se tomaron. `304` y `305` se cerraron por decisión del dueño el 2026-10-23, antes del primer mint en mainnet: la clave queda simple y el validador no se recompila (D-105).

**La serie 4xx se ordena por lo que no se deshace.** Primero `402` → `407` → `408`, los tres que
tocan hashes, `outputRef` y datum: ninguno está roto hoy, los tres son suposiciones no declaradas en
los lugares donde equivocarse deja un hilo irrecuperable o una prueba que nadie validó. Después
`401` → `403` → `406`, que son correcciones con caso reproducido. Y al final `404` → `405` → `409`
→ `410` → `411` → `412`, que es pulido. `412` es además la más barata de todas y no depende de nada.
**El hallazgo más grande de `packages/shared` no está en esta serie: ya es
[`SPEC-109`](archive/SPEC-109-tipos-de-respuesta-desde-shared.md)**, y la auditoría de packages lo confirma
desde el otro lado con el número que faltaba — 63 de los 107 tipos inferidos no tienen consumidor.
