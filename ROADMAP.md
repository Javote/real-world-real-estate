# ROADMAP — la devolución de M4, Better Auth, Effect HttpApi y MCP

**El único lugar donde se anotan los avances de estos frentes** (dueño, 2026-12-04). Lo anterior
(`specs/README.md` §Lo prioritario, `PLAN-2026-12-01`, `PLAN-2026-12-02`) queda como historia y no se
actualiza más. El detalle de cada paso vive en su spec; acá, una línea.

**Cómo se usa:**

- **Tomar una fila:** `git pull`; si su `Estado` dice `▶`, es de otra sesión. Si no, pasa a
  `▶ <carril>` en un commit de solo este archivo y se pushea antes de arrancar.
- **Cerrarla:** `✅ <fecha> <sha>` en el mismo commit que la termina. Lo que deja abierto, una fila
  nueva.

## Máxima prioridad: la devolución de M4, completa

**Va antes que todo lo demás** (dueño, 2026-12-18). Las decisiones y el detalle de cada fila, en
[`SPEC-902`](specs/SPEC-902-la-devolucion-de-m4-completa.md); qué obliga, en D-113.

| ID | Qué | Toca | Depende de | Estado |
|---|---|---|---|---|
| G0-1 | La prueba devuelve la firma, la clave pública y los hashes del lote, y un script la verifica sin la API 🟡 | `routes/evidence.routes.ts`, `platform/webauthn.ts`, una migración, `shared/src/documents.ts` | — | ✅ 2026-12-18 · [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) |
| G0-2 | Una evidencia firmada no cambia de etapa: 409 | `routes/evidence.routes.ts` | — | ✅ 2026-12-18 · [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) |
| G0-3 | Una etapa que espera el plazo lo informa, y la reconciliación la retoma al vencer 🟡 | `routes/developer-evidencia.routes.ts`, `domain/`, la pantalla de subida | — | ✅ 2026-12-18 · [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) |
| G0-4 | La nota del certifier llega al developer, con aviso al observar y al certificar | `domain/stage-transition.ts`, `developer.progress.tsx` | — | ✅ 2026-12-18 · [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) |
| GV-1 | v2 en el devnet local | `packages/cardano/src/yaci.test.ts` | — | ✅ 2026-12-18 · [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) |
| GV-2 | Una firma con una wallet real en el navegador; decide si G2 sigue así | un spike que no se mergea | GV-1 | libre · la aprueba una persona |
| G1-1 | La etapa muestra sus firmantes, su plazo y su peso | lecturas de `Stage`, pantallas de etapa | G0 | ✅ 2026-12-22 · [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) |
| G1-2 | Sección opcional del alta: pesos y plazos | `developer.project.new.tsx` | G1-1 | libre |
| G1-3 | Avisos de plazo por vencer y vencido | la reconciliación diaria | G0-3 | libre |
| G1-4 | Cronograma `peso × total` en los contratos, y "Registrar liberación" | `developer-comercial.routes.ts`, las dos pantallas de contrato | — | libre |
| G1-5 | Disputas en la web | pantallas de etapa y de contratos | — | libre |
| G2-1 | Vincular y revocar una wallet 🟡 | un módulo nuevo, una migración, los perfiles | GV-2 | libre |
| G2-2 | Armar sin enviar, juntar firmas, enviar; entradas apartadas 🔴 | `packages/cardano` | GV-2 | la lidera el dueño |
| G2-3 | El hilo nace con sus firmantes 🟡 | el alta, `domain/stage-transition.ts` | G2-1, G2-2 | libre |
| G2-4 | Firmar desde la app y ver las firmas pendientes 🟡 | un módulo nuevo, pantallas de certifier, developer y notario | G2-1, G2-2 | libre |
| G2-5 | Auditoría de firmas y `uniqueWalletsCount` | `modules/metricas`, `shared/src/audit.ts` | G2-4 | libre |
| G3-1 | Registrar y revocar passkeys desde el perfil | los cuatro perfiles | — | libre |
| G3-2 | Passkey al certificar, observar, liberar y firmar el dossier 🔴 | `platform/webauthn.ts`, `certifier.routes.ts`, `modules/dossier` | G3-1, G1-4 | la lidera el dueño |
| G3-3 | El contrato con documento, hash y dos firmas; la invitación se ancla al enviarla 🔴 | `investor.routes.ts`, `developer-comercial.routes.ts`, una migración | G3-1, G2-2 | la lidera el dueño |
| G3-4 | Las firmas en el anclaje, en el dossier y en su PDF 🔴 | `domain/anchoring.ts`, `modules/dossier` | G3-2 | la lidera el dueño |
| G3-5 | Firmar después la evidencia anterior | `routes/evidence.routes.ts` | G3-1 | libre |
| GM-1 | El notario revisa por secciones | `modules/dossier`, `notary.dossier.$dossierId.tsx` | G3-3 | libre |
| GM-2 | GPS y hora de las fotos | la subida, `project.$projectId.stage.$stageId.tsx` | — | libre |
| GM-3 | El comprador ve sus propios eventos | `audit` | — | libre |
| G4 | El ensayo en testnet | scripts | todo lo anterior | libre |
| G5 | Mainnet, con el segundo piloto 🟡 | `render.mainnet.yaml` | G4 | espera a G4 |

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
| MCP-TOK | El primer `pnx_` de Preprod, y Claude Code entrando con él ([RUNBOOK §1.6](specs/RUNBOOK-deploy.md)) | — | MCP-PRE | ✅ 2026-12-28 · de `lectura`, 31 tools y ninguna muta; revocado al terminar ([SPEC-701](specs/SPEC-701-el-mcp-de-la-app.md) §El primer token de Preprod) |
| MCP-ANC | Si Koios falla al arrancar, la API vuelve a intentar en vez de quedar sin anclar hasta el próximo reinicio 🟡 | `apps/api/src/lib/anchor.ts`, `domain/reconcile.ts`, `packages/cardano` (`AnchorConfigError`) | — | ✅ 2026-12-28 · D-075 |
| EFF-ESP | Las esperas a la cadena con Effect: plazo total para lo que una lectura espera a Koios, y el reenvío y la consulta de `real.ts` con `Schedule` y un solo camino 🟡 | `apps/api/src/domain/reconcile.ts`, `packages/cardano/src/real.ts` y sus tests | MCP-ANC | ▶ effect-esperas |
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

**Las sesiones, al 2026-12-18:** el checkout principal tiene `G0`. Una sesión nueva toma la primera fila
`G*` libre que no dependa de otra; los cinco E4 quedan detrás. Para abrirla:
`bash scripts/carril.sh abrir <nombre> 1`. Ninguno pide migración. Lo demás espera al
dueño (MCP-ON, BA2) o al abogado (MCP-LEX).
