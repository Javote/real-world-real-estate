# Plan — la semana del 2026-12-02: tres frentes, dos personas, varios agentes

> Pedido por el dueño el 2026-12-02: ordenar los tres frentes que arrancaron en paralelo para
> probar que eran viables (máquinas de estado, stack nuevo, MCP) y repartirlos entre dos
> personas, cada una con sus agentes, para cerrarlos esta semana. **El estado de cada tarea vive en
> [`README.md`](README.md) §La semana del 2026-12-02**, no acá. Los planes de cada frente siguen
> siendo la fuente de cada tarea: [`PLAN-2026-12-01-maquinas-de-estado`](PLAN-2026-12-01-maquinas-de-estado.md),
> [`PLAN-2026-12-01-stack-nuevo`](PLAN-2026-12-01-stack-nuevo.md) (+ [`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md)) y
> [`SPEC-701`](SPEC-701-el-mcp-de-la-app.md). Este documento solo dice **qué, en qué orden, quién y
> qué no se pisa**.

## 0 · De dónde parte (medido el 2026-12-02 sobre `fe589c5`)

| Frente | Hecho | Falta |
|---|---|---|
| **Máquinas de estado** | M0–M5 en `main` (M5 hoy, `a98cd18`) | M6, M7, M8 (migración, backup), M9 |
| **Stack nuevo** | R0 de HttpApi (`SPEC-800`, el código en su anexo); A4 `notification` API + W4 (`fe589c5`) | Las decisiones de §1 del plan; R0 ítems 2, 3, 6, 7, 8; R1–R7 enteros |
| **MCP** | R0 (D-107), R2 (clase por ruta), R4 (cuota en el alta), R6 (`paraAgente`); xmcp probado | R3 (idempotencia), R5 (tokens), R7 (`/mcp`), R8 (verificado) |

**Un hueco que este plan nombra porque nadie lo tenía escrito: `sesionDesde` es síncrona** y toma el
rol del JWT sin esperar a la base. Una sesión de Better Auth se lee de la base: la costura cambia de forma, y la usan Better Auth, el `CurrentUser` de
Effect y el MCP. Se cambia primero y una sola vez (B1).

## 1 · Las decisiones del dueño (hoy, antes de repartir)

| # | Pregunta | Recomendación | Qué destraba |
|---|---|---|---|
| **D1** | **Stack: ¿se congelan A4/A5 y entra el recorte de esta semana?** | **Sí.** A4/A5 (`616`, `617`) suspendidas: los módulos van directo a HttpApi. Esta semana: R2 + R3 de los módulos sin estado + Better Auth. **Fuera:** R1 (toolchain), R4 (Express sale), R6 (web por dentro), R7 (Postgres) | E1–E4, B0–B3 |
| **D2** | **Stack: la web, ¿`HttpApiClient` o cliente fino?** | **Cliente fino** que importa solo los tipos del contrato (`SPEC-800` §5: +62 kB gz si no) | E3 |
| **D3** | **Better Auth antes que R4, con la sesión por header (plugin `bearer`)** | **Sí.** El plan lo ponía después de R4 y dependiendo del *rewrite* de Render, que no está medido. Por header no depende de nada: se monta en la carcasa de hoy y la costura es `sesionDesde`. La cookie (y `SPEC-606`) cuando se mida el rewrite | B0–B3, P4 |
| **D4** | **MCP: ¿developer o buyer? ¿xmcp?** | **Developer, como D-107.** El buyer *es* más fácil (solo lectura: aceptar y rechazar son `nunca`, y sus datos son suyos), pero no es el caso pedido. Con `tools/list` filtrado por rol, el buyer de solo lectura sale casi gratis después (P6). **xmcp**: se decide en P0 con los tres criterios de `SPEC-701` §R7; con tokens propios el criterio (c) ya se cumple (la tool reenvía el `Authorization`) | P0–P6 |
| **D5** | **MCP: los tokens de agente, ¿tabla propia (`AgentToken`) o el plugin `apiKey` de Better Auth?** | **El plugin**, si B0 confirma que guarda hasheado, con prefijo, vencimiento y permisos por clave: menos cripto propia (🔴) y una sola forma de autenticar. Si no, la tabla de `SPEC-701` R5 | P4 |
| **D6** | **MCP: `/mcp` antes de que Express se vaya** | **Sí.** Las tools llaman a la API por HTTP con el token del usuario (loopback), así que `/mcp` no depende del transporte: se monta hoy en Express y en R4 es mover una línea. Revisa la frase de D-107 *"`/mcp` sobre el HttpApi"* | P3 |
| **D7** | **¿Dónde se verifica antes de mainnet?** Preprod está suspendida (D-105) y **todo push a `main` despliega a mainnet** | Verificar en local con `ANCHOR_MODE=real` contra Preprod (sin servicio), y en mainnet con `MCP_HABILITADO=false`. Reanudar Preprod solo para R8 del MCP, un día | P5, gates |

**Acciones de cuenta del dueño, hoy:** `render login` (el token del CLI venció: hay que confirmar que
mainnet corre `fe589c5`) y `turso auth login` (el backup antes de cada migración, `stack.md` §8b).

## 2 · Las dos personas y sus carriles

Un **carril** es una línea de trabajo de un agente, en su propio worktree, que commitea a `main` al
terminar cada tarea (`CLAUDE.md` §Worktrees: se cierra en el mismo turno). Cada persona lleva varios
carriles a la vez.

| Persona | Carriles | Por qué juntos |
|---|---|---|
| **P1 — dominio y MCP** | **M** (máquinas) · **P** (MCP, salvo los tokens) | M es dominio y P es dominio expuesto: ninguno toca la carcasa HTTP |
| **P2 — el stack** | **E** (Effect + HttpApi) · **B** (Better Auth) · **P4** (tokens del MCP) | Todo lo de transporte y auth en una cabeza; P4 es Better Auth |

### Carril M — las máquinas de estado (P1)

Fuente: `PLAN-2026-12-01-maquinas-de-estado.md`. Nivel 🟡.

| ID | Qué | Depende de | Hecho cuando |
|---|---|---|---|
| **M9** | Los estados sin evento de entrada (`Unit.delivered`, `Project` salvo `planning`) declarados en `shared/src/maquinas.ts`, con su test | — | test en verde; ~1 h |
| **M6** | `reanclar(eventId)` con reclamo para los eventos por commitment `Failed` o declarados vencidos; lo llaman firmar y liberar repetidos y `POST /evidence/reconcile` | — | test de carrera con la compuerta (`test/helpers/compuerta.ts`) rojo contra el código de antes |
| **M7** | Un solo escritor por máquina: `CertifierInvitation`, `Dispute`, `Dossier`, `OnChainEvent` y `Stage` escriben su estado por `transicionar`; un test falla si aparece un `.set({ status })` o `.set({ state })` fuera | M6 | **destraba E5** |
| **M8** | Migración: índice único parcial `Invitation(unitId) WHERE status = 'pending'` y los triggers de dominio de H12 | M7, backup | las dos bases sin filas que violen nada, verificado **antes** del push |

### Carril P — el MCP (P1, salvo P4)

Fuente: `SPEC-701`. M1–M5 ya están en `main`: nada de esto espera a las máquinas.

| ID | Qué | Depende de | Hecho cuando |
|---|---|---|---|
| **P0** | xmcp o `@modelcontextprotocol/server`, con los tres criterios de §R7 y montado en Express. Medio día como máximo; si no se cumplen, el SDK | — | la decisión escrita en `SPEC-701` §R7 |
| **P1** | Idempotencia (R3 de `SPEC-701`): tabla `IdempotencyKey` (migración), reclamo por `INSERT` en las tres altas (proyecto, unidades, invitaciones), la web manda la clave | — | doble clic y reintento con la misma clave no crean nada; mientras corre la primera, 409 |
| **P2** | Las tools **generadas**: una por procedimiento `lectura`/`libre` + el alta como única `ancla`, el input del schema de `shared`, anotaciones por clase, respuestas por `paraAgente`, errores por `errorParaAgente`, la lista de nombres fijada como literal en un test | — | el test de la lista y uno por clase |
| **P3** | `/mcp`: Streamable HTTP sin estado, tools que llaman por loopback con el token de quien llama, `tools/list` por rol y alcance, `MCP_HABILITADO` (default `false`, los dos Blueprints), fuera de CORS con validación de `Origin`, un span por tool, el limitador por `userId` (lo que quedó de R4) | P0, P2 | `curl` a `/mcp` con un token de developer lista sus tools y ninguna `nunca` |
| **P4** | *(P2-persona)* Tokens de agente según D5, con `AuditLog.canal` (`web`/`agente`) y el `tokenId` en el audit puestos por el contexto, y el comando `agente:token` | B2 | token revocado → 401; el audit dice `agente` |
| **P5** | R8: el guion de §Verificación de `SPEC-701` con Claude Code, en local y en el lugar que diga D7 | P1, P3, P4 | el guion entero en verde, con el audit mirado |
| **P6** | *(Opcional)* el buyer de solo lectura: sus `GET` como tools | P3 | `tools/list` del buyer sin una sola mutación |

### Carril E — Effect y HttpApi (P2)

Fuente: `PLAN-2026-12-01-stack-nuevo.md` R2–R3 y el anexo de `SPEC-800`. `effect` y `@effect/*` con
versión exacta (4.1.7). La referencia es el `AGENTS.md` y `ai-docs/` que trae el paquete, no lo que el
agente sepa de la 3.x.

| ID | Qué | Depende de | Hecho cuando |
|---|---|---|---|
| **E1** | R2, los servicios con su Layer de producción y de test: `Config`, `Db` (**envuelve** `enLote`, `transicionar`, `anclarConReclamo` sin reescribirlos: el carril M los sigue tocando), `Storage`, `Anchor`, `Clock`, `CurrentUser` (sobre la `sesionDesde` de B1), `Audit`, `Notify`; `ERROR_CODES` → errores con tag, mismos status y claves | B1 | arnés intacto |
| **E2** | R2, el piloto: los `casos.ts` de `dossier`, `disputas`, `encuestas`, `metricas` de `Result` a `Effect.gen`. **La regla de salida del dueño** (líneas, tiempo de la suite, arranque): si no le convence, el stack se frena acá | E1 | el dueño mira los tres números |
| **E3** | R3, la infraestructura: el HttpApi montado delante de Express (`makeHandler` + `FindMyWay`, como el anexo de `SPEC-800`), el middleware de seguridad sobre `CurrentUser` + la regla como anotación, el de errores con la forma de hoy, `maxFileSize`, el cliente fino de la web (D2), y `openapi-freshness` comparando semántica | — (arranca en paralelo con E1 sobre `sesionDesde`) | un endpoint real servido por HttpApi con la `MATRIZ` intacta |
| **E4** | R3, los módulos sin estado, **un agente por módulo**: `dossier`, `disputas`, `encuestas`, `metricas`, `notificaciones`, `profile`·`user`, `audit`. Cada uno: grupo de HttpApi en `shared` (por subruta, no por el índice), handlers de una línea, la ruta Express/oRPC borrada, sus métodos de `port.ts` por el cliente fino | E2, E3 | por módulo: e2e de sus test IDs y coverage 100 |
| **E5** | R3, los módulos con estado: `unit`·`invitation`·`contract`·`payment`, `evidence` (multipart), `stage`, `project` | **M7**, E4 | probablemente la semana que viene |

### Carril B — Better Auth (P2)

Fuente: `PLAN-2026-12-01-stack-nuevo.md` R5, con D3.

| ID | Qué | Depende de | Hecho cuando |
|---|---|---|---|
| **B0** | Spike (R0 ítem 7): `better-auth` 1.7.29 sobre una **copia** de la base: verifica un `passwordHash` bcrypt existente con `hash`/`verify` propios (cost 10), el adaptador de Kysely con el `LibsqlDialect` de hoy, la tabla `User` de hoy mapeada (no una segunda tabla de usuarios), el plugin `admin` con los cinco roles, `bearer`, y si `apiKey` cumple D5 | — | las respuestas escritas en una `SPEC-8xx` |
| **B1** | **La costura primero**: `sesionDesde` pasa a devolver una promesa, todavía con el JWT adentro, y sus tres usos se adaptan. Un commit chico que destraba E1 y P4 | — | arnés intacto |
| **B2** | Better Auth detrás de la costura: migración de sus tablas (las credenciales se copian sin rehashear), `POST /auth/login` y los demás paths de M2-D5 delegan, rate limit del login con `trustedProxyHeaders` acorde a `TRUST_PROXY_HOPS=1` (D-045), `isActive` → revocar sesiones, `JWT_SECRET` → el secreto de Better Auth en los dos Blueprints (D-076). La web sigue con el token en `sessionStorage` | B0, B1, backup | **las cinco cuentas de cada red entran con su password de siempre**; `MATRIZ` intacta |
| **B3** | Los documentos en el mismo commit que B2: D-1xx de Better Auth, D-042 reescrita, regla 4 de `CLAUDE.md` (bcrypt por `hash`/`verify`), `apps/api/CLAUDE.md` | B2 | — |

## 3 · El orden en el tiempo

```
           P1                                        P2
Día 0      D1–D7 con el dueño · render/turso login · backup
(mié)      M9 · M6 · P0 · P2                          B0 · B1 · E3
Día 1      M7 · P1 · P3                               E1 · E3 · B2
(jue)                                                  (regla de salida de E2 al final del día)
Día 2      M8 (backup) · P5 (si P4 llegó) · P6         E2 → E4 (un agente por módulo) · P4 · B3
(vie)
Colchón    lo que se corrió + E5 si M7 entró
```

**El camino crítico es B0 → B2 → P4 → P5**: si B0 encuentra un problema con el `LibsqlDialect` o con
mapear `User`, el MCP se queda sin tokens. Por eso B0 va primero el día 0, y si falla, P4 hace la
tabla propia de `SPEC-701` R5 sobre el JWT de hoy (D5) y el MCP no espera a Better Auth.

## 4 · Lo que no se pisa

1. **Migraciones:** esta semana hay cuatro (M8, P1, B2, P4 si D5 cae en tabla propia). **El número se
   asigna al pushear: el próximo libre**, con rebase justo antes. Hasta el push no está aplicada en
   ningún lado, así que renombrarla no es "editar una migración aplicada". Cada una sale con el backup
   de las dos bases del mismo día.
2. **La costura de auth es una sola** (`sesionDesde`, después `CurrentUser`): la cambia B1 y nadie
   más. P3 y P4 reenvían el header, no leen el token.
3. **El carril M es dueño de `enLote`, `transicionar`, `anclarConReclamo` y `maquinas.ts`**; E1 los
   envuelve sin reescribirlos. Un módulo con estado no pasa a HttpApi antes de M7.
4. **Archivos de todos** (`shared/src/errors.ts`, `platform/config.ts`, `render.yaml`,
   `render.mainnet.yaml`, `apps/web/src/api/port.ts`): solo se agrega, y se hace rebase antes de
   cada push. Una variable nueva va a los dos Blueprints o `render-config.test.ts` se pone rojo.
5. **`specs/README.md`:** cada carril toca solo sus filas de §La semana del 2026-12-02.
6. **Todo push a `main` despliega a mainnet** (Preprod suspendida): lo nuevo entra apagado
   (`MCP_HABILITADO=false`, `ANCHOR_MODE=real`) y el deploy se sigue hasta `live` con el commit
   (`CLAUDE.md` §Commits).
7. **Un worktree no trae `apps/api/.env`**: copialo del checkout principal o el e2e falla en el login.

## 5 · Lo que no entra esta semana

R1 (pnpm 11, Node 26, TS 7, Vite+) · R4 (Express sale; incluye medir el rewrite de Render) · R6
(React Aria, TanStack Form, Paraglide) · R7 (Postgres) · E5 si M7 se atrasa · OAuth para claude.ai y
ChatGPT (`SPEC-702`) · el MCP encendido en mainnet (pide el texto revisado por un abogado, D-107) ·
`SPEC-222` (PWA) · la pasada manual de `SPEC-112`.

## 6 · Cómo arranca un agente con una tarea

1. `gh run list --workflow ci.yml --limit 1`: si `main` está rojo, eso primero.
2. Leé la fila de la tarea acá, su fuente (el plan o la spec del frente) y el `CLAUDE.md` del frente
   que toca. Nada más.
3. Worktree propio, `pnpm install`, `cp ../../apps/api/.env apps/api/.env` (o la ruta que
   corresponda).
4. `pnpm precommit && git add … && git commit … && git push origin HEAD:main`, con el ID de la tarea
   en el commit (`[M6]`, `[P1]`, `[E4]`, `[B2]`) y su fila del README actualizada en el
   mismo commit.
5. CI hasta el verde, el deploy hasta `live` con el commit, y el worktree borrado.
