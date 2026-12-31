# Las tablas de pendientes de diciembre, hasta el 2026-12-28

> Historia. Lo que falta y lo entregado están en [`ROADMAP.md`](../../ROADMAP.md).

## Lo prioritario: Effect + Better Auth, y el MCP (dueño, 2026-12-03)

> **No se actualiza desde el 2026-12-04.** Queda como historia.

**Son los dos frentes que más importan.** Esta tabla tiene solo eso: lo hecho en una línea por
frente y lo que falta paso por paso. **▶ ya** quiere decir que arranca hoy, en paralelo con los
demás ▶: son siete y no se pisan. El detalle de cada paso está en su fuente, y la lista completa de
lo que corre en paralelo, también fuera de estos dos frentes, en §En paralelo, desde el 2026-12-03.

| Frente | Paso | Qué | Depende de | Quién | Estado |
|---|---|---|---|---|---|
| **Effect + Better Auth** | — | **Hecho:** B0 (spike, [`SPEC-801`](../SPEC-801-b0-el-spike-de-better-auth.md)), B1 (la costura `sesionDesde`), B2 + B3 (Better Auth detrás de la costura, la credencial en `Account`, migración `0017`, D-109), E1a (`Entorno`, `Db`, `Audit`, `CurrentUser` y `ERRORES`, con su capa de test) | — | — | ✅ 2026-12-02/03 |
| | BA1 | **Revisar D-109 línea por línea.** Está escrita como propuesta y espera esa revisión (🟡, la sesión 🔴) | — | dueño | **▶ ya** |
| | BA2 | **Borrar `JWT_SECRET`** de `propnexus-api` y `propnexus-api-mainnet`, en otra sesión que la de B2 (`SPEC-801` §Cómo sale, paso 5). En el código y en los Blueprints ya no está; en el dashboard de Render, sin verificar | — | dueño | **▶ ya** |
| | E2 | **El piloto:** `modules/dossier/casos.ts` de `Result` a `Effect.gen` y los tres números de la regla de salida (líneas, tiempo de la suite, arranque). **Es el gate de todo lo que sigue en Effect**: si el dueño dice que no, Effect queda solo adentro y el frente termina acá. **Hecho 2026-12-04, los números en [`PLAN-2026-12-01`](../PLAN-2026-12-01-stack-nuevo.md) §R2:** `casos.ts` 356 → 384 líneas, la suite sin diferencia medible bajo carga (~+8 % de CPU estimado), el arranque +0,35–0,43 s de CPU por cargar `effect`. **Gate aprobado por el dueño el 2026-12-04:** el costo es marginal y se paga; Effect y HttpApi siguen | E1a ✅ | agente; el gate, el dueño | ✅ 2026-12-04 |
| | R0.2-3 | **El rewrite del static site y el arranque de HttpApi en Render free.** Decide si la sesión de Better Auth pasa a cookie de primera parte o sigue por `bearer`, y si R4 se queda sin CORS | — | el dueño crea dos servicios de prueba; el agente, el script | **▶ ya** |
| | R0.6 | **Vite+ y TS 7 con `@effect/tsgo`**, medidos en una rama que no se mergea: el chequeo de Effect en el build | — | agente | **▶ ya** |
| | E1b | `Anchor` y `Notify` como servicios; los `casos.ts` de `disputas`, `encuestas`, `metricas` y `notificaciones` en Effect. **Hecho 2026-12-04:** `dossier` usa los dos servicios nuevos, la liberación de pago corre la encuesta con `correr`, y con el último caso fuera de `Result` se borraron `Result`/`ok`/`err` de `shared` y `valor` de la API. **`Storage` no entra todavía**: ningún caso de Effect guarda archivos hasta `evidence` (E5), y un servicio sin quien lo use es infraestructura para un problema futuro | E2 ✅ | agente | ✅ 2026-12-04 |
| | E3 | **El HttpApi delante de Express:** `makeHandler` + `FindMyWay` (anexo de [`SPEC-800`](../SPEC-800-r0-el-spike-de-httpapi.md)), el middleware de seguridad sobre `CurrentUser` con la regla como anotación, los errores con la forma de hoy, `maxFileSize`, el cliente fino de la web (D2), `openapi-freshness` comparando semántica y `ERRORES` a `shared` por una subruta propia. **Hecho 2026-12-04 ([`SPEC-802`](../SPEC-802-e3-el-httpapi-delante-de-express.md)):** `GET /notary/dossiers/:id` lo sirve el HttpApi, con la `MATRIZ` intacta y los cuerpos de error de oRPC literales; `maxFileSize` espera al primer endpoint con archivo (E5) | E2 ✅ | agente | ✅ 2026-12-04 |
| | E4 | **Los módulos sin estado, un agente por módulo:** `dossier`, `disputas`, `encuestas`, `metricas`, `notificaciones` y `audit` (grupo en `shared`, handlers de una línea, la ruta vieja borrada, `port.ts` por el cliente fino). **✅ 2026-12-29 ([`SPEC-803`](../SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md)):** las cinco lecturas de `dossier` ✅ 2026-12-04 y sus tres mutaciones ✅ 2026-12-04 (el HttpApi pasó delante de `express.json()`); faltan el PDF y el link público, y los otros cinco módulos | E1b ✅, E3 ✅ | agente, en serie | **▶ en curso** |
| | BA3 | **`profile`·`user`·`auth` en HttpApi:** los paths de M2-D5 se quedan y delegan en Better Auth | E3 | agente | en paralelo con E4 |
| | E5 | **Los módulos con estado:** `unit`·`invitation`·`contract`·`payment`, `evidence`, `stage` y `project` | E4 | agentes | — |
| | BA4 | **La sesión de la web en una cookie de primera parte**, fuera de `localStorage`; sigue a [`SPEC-606`](../SPEC-606-la-sesion-por-pestana.md). Solo si R0.2 confirma el rewrite; si no, sigue por header | R0.2, R4 | agente; revisión del dueño (🔴) | — |
| | R4 | **La API sin Express:** HttpApi sobre el servidor de Effect, helmet como middleware, `@effect/opentelemetry`, el entorno en el `Config` de Effect y el rewrite en los dos Blueprints | E5, R0.2 | agente; deploy con backup, el dueño | — |
| **MCP** | — | **Hecho** ([`SPEC-701`](../SPEC-701-el-mcp-de-la-app.md)): R0 (D-107), R2 (una clase por ruta), R3 = P1 (`Idempotency-Key` en las altas), R4 (cuota de anclajes en el alta), R5 = P4 (tokens `pnx_` sobre `apiKey`, con el canal en el audit), R6 (`paraAgente`), P0 (el SDK oficial), P2 (el catálogo: 57 tools como dato) y P3 (`/mcp` en Express, apagado por `MCP_HABILITADO`: 39 tools para un developer con escritura) | — | — | ✅ 2026-12-01/04 |
| | LEX | **El texto legal (D-107):** lo que acepta el developer al emitir el token (responde por lo que su agente le manda a su proveedor de LLM) y la parte de la política de privacidad que lo cubre. **Borrador hecho 2026-12-04:** [`LEX-2026-12-04`](../LEX-2026-12-04-texto-legal-del-mcp.md), en es-AR y en-US, con diez preguntas para el abogado. No hay política de privacidad de la que sea sección: hay que escribirla | — | abogado | **espera al abogado** |
| | P6 | *(Opcional)* el buyer de solo lectura: sus `GET` como tools (sumar `buyer` a `ROLES_DE_V1`) | P3 ✅ | agente | en paralelo con P5 |
| | P5 | **v1 verificada (R8):** el guion de `SPEC-701` §Verificación con Claude Code, en local con `ANCHOR_MODE=real` y `MCP_HABILITADO=true` contra Preprod (D7). **Corrido el 2026-12-04 ([`SPEC-701`](../SPEC-701-el-mcp-de-la-app.md) §P5):** verde todo menos la cadena: proyecto, 3 unidades a `12000000`, invitación, audit `canal = agente`, idempotencia, cuota (429), alcance y token revocado (401). **Los 10 anclajes quedaron `Failed`: la `BLOCKFROST_API_KEY` es inválida** (Blockfrost: 403), la local y **la de `propnexus-api` en Render, que no ancla en Preprod desde por lo menos el 2026-11-30**. **Repetido el mismo día con Koios, sin clave (D-111): 10 de 10 `Confirmed` con TXID** | P3 ✅ | agente | ✅ 2026-12-04, en local |
| | ON | **El MCP en mainnet:** `MCP_HABILITADO=true` en `render.mainnet.yaml`, con una decisión escrita (invariante 6 de `SPEC-701`) | P5, LEX revisado | dueño | — |
| | Después | El `McpServer` de `effect/ai` en vez del SDK, y las tools llamando adentro del proceso en vez de por loopback | R4 | — | se revisa con R4 |
| | Fuera | OAuth para claude.ai y ChatGPT (`SPEC-702`), las otras `ancla` (con confirmación humana), otros roles y archivos por MCP | decisión del dueño | — | fuera de v1 |

**El camino crítico de cada frente:** en Effect, **E2 ✅ → gate ✅ → E3 ✅ → E4 → E5 → R4**; en el MCP,
**P3 → P5 → encenderlo en mainnet**, con el texto legal en paralelo. Los dos se tocan una sola vez,
en R4, y el MCP no espera a ninguno de Effect: las tools llaman por loopback.

### En paralelo, desde el 2026-12-03

**Medido sobre `0b1109c`, con CI en verde.** Los carriles M y A están cerrados salvo P5, y mainnet
corre el piloto desde el 2026-10-31 (§Antes de mainnet). Lo que queda abierto y ya decidido son
**nueve caminos que no comparten archivos, migraciones ni decisiones pendientes**: se pueden tomar
todos a la vez, uno por persona o agente, cada uno en su worktree (`PLAN-2026-12-02` §7). **Ninguno
pide migración.** Los que tocan `apps/api/src/app.ts`, `platform/config.ts` o los Blueprints solo
agregan, y hacen rebase antes del push (`PLAN-2026-12-02` §5).

| # | Camino | Fuente | Quién | Toca | Hecho cuando | Destraba |
|---|---|---|---|---|---|---|
| 1 | **P3 ✅ (2026-12-04) → P6 → P5: el MCP, verificado.** P3 está hecho (`SPEC-701` §P3). P5 corrió el 2026-12-04 (`SPEC-701` §P5), verde salvo los anclajes: espera una `BLOCKFROST_API_KEY` válida en `apps/api/.env`. Queda P6 (el buyer de solo lectura, opcional) | [`SPEC-701`](../SPEC-701-el-mcp-de-la-app.md) §R7 y §Verificación · `PLAN-2026-12-02` carril P | agente; P5, una persona con Claude Code y el `.env` real | `apps/api` (el montaje y `config.ts`), los dos Blueprints · 🟡 | P3: `curl` a `/mcp` con un `pnx_` de developer lista sus tools y ninguna `nunca`. P5: el guion entero en verde y el audit con `canal = agente` | el MCP en mainnet, junto con el camino 8 |
| 2 | **E2: el piloto de Effect y su gate.** `modules/dossier/casos.ts` de `Result` a `Effect.gen` sobre los servicios de E1a, y los tres números de la regla de salida: líneas antes y después, tiempo de la suite y arranque | `PLAN-2026-12-02` carril E · [`PLAN-2026-12-01`](../PLAN-2026-12-01-stack-nuevo.md) §R2 | agente; el gate, el dueño | `apps/api/src/modules/dossier/` · 🟡 | arnés intacto y los tres números escritos para el dueño — **✅ 2026-12-04, gate aprobado el mismo día** | E1b, E3 y E4: el resto del carril E |
| 3 | **R0.6: Vite+ y TS 7, medidos.** En una rama que no se mergea: Vite+ (Oxlint, Oxfmt, Vitest 5) con coverage v8 al 100 en las cuatro partes y una sola copia de Vitest (`pnpm why vitest`), y TS 7 con `@effect/tsgo` sobre el repo entero. Las respuestas, en una spec nueva de la serie `8xx` | `PLAN-2026-12-01` §R0, ítem 6 · [`SPEC-800`](../SPEC-800-r0-el-spike-de-httpapi.md) §Lo que queda de R0 | agente | de `main`, solo la spec nueva | la spec dice con números si R1 puede arrancar y qué se rompe | R1, y por él R6 |
| 4 | **R0.8: dónde vive Postgres.** Candidatos gratuitos en `us-west-2`, sin vencimiento y compatibles con D-040, leídos de su documentación con fecha (incluido si el Postgres gratuito de Render sigue venciendo a los 30 días) | `PLAN-2026-12-01` §R0, ítem 8 | agente; una cuenta de prueba, si hace falta, el dueño | solo la spec | una tabla de candidatos con región, límites y vencimiento | R7, cuando el dueño lo apruebe |
| 5 | **R0.2 + R0.3: el rewrite y el arranque, en Render.** El dueño crea dos servicios de prueba en Render free (un static site y un servicio Node con el spike de `SPEC-800`); el agente deja listo el script que mide `POST` y `PATCH` con JSON, `Cookie` y `Set-Cookie`, `Authorization`, un 4xx con su JSON, un multipart de 200 MB, el corte con la API dormida y si llega `X-Forwarded-For` (D-045) | `PLAN-2026-12-01` §R0, ítems 2 y 3 · `SPEC-800` §Lo que queda de R0 | el dueño (los servicios); agente (el script y la lectura) | nada de `main`; los servicios se borran al terminar | los números, en `SPEC-800` | las decisiones 6 (cookie o `bearer`, y con eso `SPEC-606`) y 7 (la subida) del plan, y R4 |
| 6 | **Koios como segunda fuente: la medición.** Que el provider de Koios que trae Lucid evalúe bien Plutus V3: `yaci.test.ts` con ese provider, como dice el ítem 8 de §Antes de mainnet; si yaci no sirve una API de Koios, contra Preprod. No toca producción | §Antes de mainnet, ítem 8 · D-005 | agente | `packages/cardano`, solo tests · 🟡 | se sabe si el anclaje anda con Koios. El paso siguiente (Koios como respaldo de `confirmedAt`) lo decide el dueño | dejar de depender de una sola empresa |
| 7 | **`SPEC-112`: la pasada manual con VoiceOver**, con el checklist de su §5. Cada hallazgo sale a una spec propia, como salieron `113` y `114` | [`SPEC-112`](../SPEC-112-pasada-de-accesibilidad-con-voiceover.md) §5 | una persona con VoiceOver | nada; los hallazgos, a specs nuevas | el checklist recorrido y el registro escrito | cerrar la única spec de pulido abierta |
| 8 | **El texto legal del MCP (D-107).** Borrador hecho el 2026-12-04 ([`LEX-2026-12-04`](../LEX-2026-12-04-texto-legal-del-mcp.md)); falta el abogado. Un borrador de lo que el developer acepta al emitir el token (responde por lo que su agente le manda a su proveedor de LLM) y de la parte de la política de privacidad que lo cubre, para que lo revise un abogado | D-107 · `SPEC-701` §Decisiones que pide, 5 | agente (el borrador); el abogado | un `.md` en `specs/` | el abogado devolvió el texto revisado | encender `/mcp` en mainnet (invariante 6 de `SPEC-701`), junto con el camino 1 |
| 9 | **`SPEC-222`: la PWA.** Su condición (después de entregar M3) se cumplió el 2026-10-30. La rama `spec-222-pwa` está 179 commits atrás de `main`, con 6 propios: rebase, `pnpm verify`, e2e y merge | [`SPEC-222`](../SPEC-222-la-pwa-que-d-065-decidio.md) · Fase 1, ítem 9 | agente, **cuando el dueño diga que sí**: revertir el commit no desinstala un service worker | `apps/web` (manifest, íconos, service worker) | la PWA se instala desde producción y nunca cachea la API | — |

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
