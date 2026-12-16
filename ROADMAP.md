# ROADMAP — Better Auth, Effect HttpApi y MCP

**El único lugar donde se anotan los avances de estos tres frentes** (dueño, 2026-12-04). Lo anterior
(`specs/README.md` §Lo prioritario, `PLAN-2026-12-01`, `PLAN-2026-12-02`) queda como historia y no se
actualiza más. El detalle de cada paso vive en su spec; acá, una línea.

**Cómo se usa:**

- **Tomar una fila:** `git pull`; si su `Estado` dice `▶`, es de otra sesión. Si no, pasa a
  `▶ <carril>` en un commit de solo este archivo y se pushea antes de arrancar.
- **Cerrarla:** `✅ <fecha> <sha>` en el mismo commit que la termina. Lo que deja abierto, una fila
  nueva.

## Hecho

| Frente | Qué | Dónde |
|---|---|---|
| Better Auth | B0–B3: Better Auth detrás de `sesionDesde`, la credencial en `Account` (migración `0017`), sesión por header `bearer` | D-109 · `SPEC-801` |
| Effect | E1a, E1b (servicios `Entorno`, `Db`, `Audit`, `CurrentUser`, `Anchor`, `Notify`; los `casos.ts` en `Effect.gen`), E2 (gate aprobado), E3 (HttpApi delante de Express) | `SPEC-802` · `PLAN-2026-12-01` §R2 |
| Effect | E4 `dossier`: las 5 lecturas y las 3 mutaciones, en HttpApi | `SPEC-803` |
| MCP | v1 para developer, y el buyer de solo lectura: `/mcp`, tokens `pnx_`, clases por ruta, idempotencia, cuota de anclajes, audit `canal = agente`. Encendido en Preprod desde el 2026-12-16; en mainnet, apagado por `MCP_HABILITADO` | `SPEC-701` · D-107 |
| MCP | P5: la demo de punta a punta con Claude Code, en local contra Preprod con Koios: 10 de 10 anclajes `Confirmed` | `SPEC-701` §P5 · D-111 |

## Lo que sigue

`Toca` es lo propio de la fila; lo común está abajo. 🟡 = revisión humana línea por línea,
sobre el commit ya pusheado (`CLAUDE.md` §Niveles de autonomía).

| ID | Qué | Toca | Depende de | Estado |
|---|---|---|---|---|
| E4-dossier | El PDF del dossier (no es JSON) y el link público (sin sesión: grupo sin `Autorizacion`, limitador por path) | `modules/dossier/` · `shared/src/http-api/dossier.ts` | — | ✅ 2026-12-04 · [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E4-disputas | `disputas` a HttpApi | `modules/disputas/` · `shared/src/http-api/disputas.ts` | — | libre |
| E4-encuestas | `encuestas` a HttpApi | `modules/encuestas/` · `shared/src/http-api/encuestas.ts` | — | libre |
| E4-metricas | `metricas` a HttpApi | `modules/metricas/` · `shared/src/http-api/metricas.ts` | — | libre |
| E4-notificaciones | `notificaciones` a HttpApi | `modules/notificaciones/` · `shared/src/http-api/notificaciones.ts` | — | libre |
| E4-audit | `audit` a HttpApi | sus rutas · `shared/src/http-api/audit.ts` | — | libre |
| BA3 | `profile`·`user`·`auth` en HttpApi: los paths de M2-D5 se quedan y delegan en Better Auth 🟡 | `routes/profile.routes.ts`, `platform/better-auth.ts` | — | ✅ 2026-12-04 · [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| BA1 | Revisar D-109 línea por línea (la sesión es 🔴). Dueño, 2026-12-04: si los tests de cada obligación pasan, se aprueba | — | — | ✅ 2026-12-04 · D-109 aprobada |
| BA2 | Borrar `JWT_SECRET` del dashboard de Render en las dos APIs (en código y Blueprints ya no está). Dueño, 2026-12-04: todavía no | — | — | dueño, más adelante |
| MCP-K | Preprod en Render con Koios: `CARDANO_PROVIDER=koios` en `render.yaml`. Hoy `propnexus-api` no ancla (clave de Blockfrost muerta) 🟡 | `render.yaml` | — (el dueño dijo sí, 2026-12-04) | ✅ 2026-12-04 · backup en `~/Backups/propnexus/2026-12-04_mcp-k` |
| MCP-BF | Mainnet fuera de Blockfrost antes del **2027-01-31** (cierra), con backup verificado 🟡 | `render.mainnet.yaml` | MCP-K andando | ✅ 2026-12-04 · backup en `~/Backups/propnexus/2026-12-04_mcp-bf` · falta el primer anclaje por Koios |
| MCP-P6 | *(Opcional)* el buyer de solo lectura: `buyer` en `ROLES_DE_V1` | `platform/agente.ts` y su test | — | ✅ 2026-12-16 `6dbb7b0` · 24 tools, ninguna muta. Mostró una fuga de la API, cerrada en `d656dae` y `8c44240`: los datos de un comprador los ven él, su developer y el admin ([SPEC-701 §P6](specs/SPEC-701-el-mcp-de-la-app.md)) |
| MCP-PRE | `/mcp` encendido en Preprod: `MCP_HABILITADO=true` en `render.yaml` (esperaba a P5, que pasó) 🟡 | `render.yaml` | MCP-K, P5 | ✅ 2026-12-16 `6dbb7b0` |
| MCP-TOK | El primer `pnx_` de Preprod, y Claude Code entrando con él: hasta hoy con token se probó solo en local ([RUNBOOK §1.6](specs/RUNBOOK-deploy.md)) | — | MCP-PRE | dueño |
| MCP-LEX | El texto legal: borrador en `specs/LEX-2026-12-04-texto-legal-del-mcp.md` | — | — | espera al abogado |
| MCP-ON | `/mcp` en mainnet: `MCP_HABILITADO=true` en `render.mainnet.yaml`, con decisión escrita | `render.mainnet.yaml`, `render-config.test.ts` (fija que está apagado) | MCP-LEX, MCP-BF | dueño |
| M4-F1 | Validador v2: `StagePolicy` (firmantes M-de-N, `deadline`, `weight_bps`) en `fsm.ak` y `stage.ak`; `plutus-v1.json` congelado y `cardano` todavía en v1 🟡 | `contracts/`, `packages/cardano/src/blueprint.ts` | — | ✅ 2026-12-04 · aceptada por el dueño con los tests en verde, 2026-12-09 |
| M4-F2 | `cardano` habla v1 y v2: codec del datum v2, firmantes y cota inferior en la tx 🟡 | `packages/cardano` | M4-F1 | ✅ 2026-12-04 · aceptada con F1 por el dueño y `test:yaci` 6/6, 2026-12-09 |
| M4-F3 | Migración `0020`, la política en el alta del proyecto (por API y MCP, sin formulario), el avance ponderado 🟡 | `apps/api/migrations`, `modules/project`, `shared/src/stage*.ts`, `apps/web/src/lib/stageProgress.ts` | M4-F2 | ✅ 2026-12-04 · `HILOS_V2` en Preprod; en mainnet desde F5 |
| M4-F4 | Evidencia firmada con passkey: registro, firma del lote, verificación, `EVIDENCE_UNSIGNED` 🔴 | `modules/evidence`, una ruta de passkeys, `apps/web` (la firma al subir) | — | ✅ 2026-12-04 · `9ead6f2` live en Preprod y mainnet |
| M4-F5 | Preprod, después mainnet con backup; reescribir `reading-of-the-som.md` §2–5, el whitepaper v1.1 y los PDF de M4 🟡 | `render*.yaml`, `specs/evidencia-m3`, `specs/evidencia-m4*` | M4-F1…F4 | ✅ 2026-12-09 · Preprod, mainnet (`HILOS_V2=true`, backup en `~/Backups/propnexus/2026-12-09_f5`, sin proyecto de prueba), el 409 antes del plazo (`0da4479`), el whitepaper v1.1 y los PDF 2 y 3 de M4 revisados ([SPEC-901 §F5](specs/SPEC-901-firmantes-pesos-y-plazos-en-el-validador.md)) |
| M4-F6 | Reference script de v2: `ref:publish` publica v1 y v2, y cada hilo referencia el de su versión 🟡 | `packages/cardano` | M4-F5 | ✅ 2026-12-10 · código en `7b658d5`; publicado en mainnet por el dueño (`a1148b8a…21da`, 14,51 ADA, en `stack.md` §8b y el PDF 2 de M4) · API de mainnet reiniciada a las 20:40 UTC, después de publicar |
| MCP-bugs | Lo que mostró P5: `totalUnits` no cuenta las unidades creadas (¿lo pide M2-D5?) e `ISSUE_AGENT_TOKEN` queda con `canal = web` cuando lo emite el comando | `modules/project`, `db/agente-token.ts` | — | ✅ 2026-12-16 `6dbb7b0` · `totalUnits` se declara, lo pide M2-D1: ahora la tool lo dice; el comando deja `origen: "comando"` en el audit |

**Después, en orden:** E5 (`unit`·`invitation`·`contract`·`payment`, `evidence`, `stage`, `project`),
R4 (la API sin Express), BA4 (sesión en cookie, si R0.2 lo confirma) y el `McpServer` de `effect/ai`.

## Archivos comunes: solo se agrega, y rebase antes del push

- `packages/shared/src/http-api/index.ts` (el `.add(<Grupo>)` de `Api`) y `apps/api/src/platform/http-api.ts`
  (el `Layer.provide` del grupo). **Un módulo nuevo pone sus handlers en `modules/<módulo>/http-api.ts`**
  y en `platform/http-api.ts` suma una línea: así dos carriles no editan el mismo bloque.
- `apps/web/src/api/port.ts` y `port.contract.test.ts`; `apps/api/test/http-api.test.ts` y
  `packages/shared/src/http-api/http-api.test.ts` (las listas de rutas esperadas).
- **Generados: no se mergean, se regeneran después del rebase**: `apps/api/api-docs/propnexus.openapi.json`
  (`pnpm --filter @plataforma/api docs:openapi`) y `packages/shared/src/contract/contract.min.json`
  (`pnpm --filter @plataforma/shared contract:min`).

**Las sesiones, al 2026-12-16:** ninguna fila está tomada. M4 (`F1`–`F6`) y los carriles `auth` y `mcp`
terminaron. Lo libre son los cinco E4, que no dependen entre sí: una sesión nueva abre
`bash scripts/carril.sh abrir e4 1` y toma E4-disputas. Ninguno pide migración. Lo demás espera al
dueño (MCP-TOK, MCP-ON, BA2) o al abogado (MCP-LEX).
