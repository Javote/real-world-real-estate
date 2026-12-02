# Plan — la semana del 2026-12-02: tres frentes, dos o más personas, varios agentes

> Pedido por el dueño el 2026-12-02: ordenar los tres frentes que arrancaron en paralelo para
> probar que eran viables (máquinas de estado, stack nuevo, MCP) y repartirlos para cerrarlos esta
> semana. **Revisado la tarde del mismo día**: la primera versión repartía por frente, y así el camino
> crítico (B0 → B2 → P4 → P5) quedaba partido entre las dos personas, con la que lo cargaba también
> a cargo de Effect, mientras la otra se quedaba con lo liviano. Esta reparte **por cadena de
> dependencias** y empieza por el camino crítico.
>
> **El estado de cada tarea vive en [`README.md`](README.md) §La semana del 2026-12-02**, no acá. Las
> fuentes de cada tarea siguen siendo [`PLAN-2026-12-01-maquinas-de-estado`](PLAN-2026-12-01-maquinas-de-estado.md),
> [`PLAN-2026-12-01-stack-nuevo`](PLAN-2026-12-01-stack-nuevo.md) (+ [`SPEC-800`](SPEC-800-r0-el-spike-de-httpapi.md)) y
> [`SPEC-701`](SPEC-701-el-mcp-de-la-app.md). Este documento dice **qué, en qué orden, quién y qué no
> se pisa**.

## 0 · De dónde parte (2026-12-02, sobre `50bc1df`)

| Frente | Hecho | Falta |
|---|---|---|
| **Máquinas de estado** | M0–M7 y M9 en `main`. En local, todo en verde: `pnpm verify`, `contracts:verify` y los 104 e2e | **M8**, en curso en otra sesión (worktree `m8-migracion-dominios`, migración sin pushear) |
| **Stack nuevo** | R0 de HttpApi (`SPEC-800`); A4 `notification` (`fe589c5`) | B0–B3, E1–E4 |
| **MCP** | R0 (D-107), R2 (clase por ruta), R4 (cuota en el alta), R6 (`paraAgente`); xmcp probado | P0–P6 |

**Mainnet corre `72fc9f7` (M6)**: Render no creó el deploy de M7 ni el de M9. Sale con el próximo
deploy que dispare el dueño (`CLAUDE.md` §Commits).

## 1 · Las decisiones: cerradas

**El dueño cerró D1–D7 el 2026-12-02 como las recomendaba este plan**, escritas en **D-108**:

| # | Qué quedó |
|---|---|
| D1 | A4/A5 (`SPEC-616`, `SPEC-617`) suspendidas: los módulos van directo a HttpApi. Esta semana: R2 + R3 de los módulos sin estado + Better Auth. Fuera: R1, R4, R6, R7 |
| D2 | La web habla con un **cliente fino** que importa solo los tipos del contrato; `HttpApiClient` queda para Node |
| D3 | **Better Auth antes que R4**, con la sesión por header (plugin `bearer`); la cookie, cuando se mida el *rewrite* |
| D4 | MCP del **developer** (D-107); xmcp o el SDK se decide en P0 |
| D5 | Los tokens de agente, con el plugin **`apiKey`** de Better Auth **si B0 confirma** que guarda hasheado, con prefijo, vencimiento y permisos por clave. Si no, la tabla `AgentToken` de `SPEC-701` R5 |
| D6 | `/mcp` se monta **ya en Express**: las tools llaman a la API por loopback, así que no dependen del transporte |
| D7 | Se verifica en local con `ANCHOR_MODE=real` contra Preprod, y en mainnet con `MCP_HABILITADO=false`. Preprod se reanuda un día, solo para P5 |

## 2 · El grafo y el camino crítico

```
           ┌──────────────── B0 (spike Better Auth: responde D5) ───────────────┐
           │                                                                     ▼
 B1 (la costura) ──────────────────────────────────────────────────► B2 ∥ P4 ───────► P5 (R8 verificado)
   │                                                                     ▲           ▲
   │                         P0 (xmcp o SDK) ──► P2 (tools) ──► P3 (/mcp) ───────────┤
   │                         P1 (idempotencia) ──────────────────────────────────────┘
   │
   └──► E1a (servicios del piloto) ──► E2 (piloto · GATE del dueño) ──► E1b · E3 ──► E4 (un agente por módulo)
```

**Dos cadenas largas, y las dos empiezan en B1**: la del MCP verificado (B1 → B2 → P4 → P5, con B0
al lado) y la de Effect (B1 → E1 → E2 → E3 → E4). **El camino crítico es el del MCP**: es más larga,
tiene dos migraciones en producción y termina en lo que pidió el dueño (*"creá tal proyecto"* desde
un agente). La de Effect tiene un gate del dueño en el medio que puede frenarla.

**Lo que cambia respecto de la primera versión**, para acortar el camino crítico y sacar cruces:

1. **B1 va primero, hoy, antes que cualquier otra cosa**: es un commit chico y destraba las dos
   cadenas.
2. **B0 corre en paralelo con B1**: es un spike sobre una copia de la base y no depende de nada.
3. **P4 no espera a que B2 termine**: si B0 confirma `apiKey`, sus tablas, `AuditLog.canal` y las
   de Better Auth van en **una sola migración** (un backup en vez de dos), y el código de P4 se escribe
   en paralelo con el de B2 desde lo que diga B0. Entra a `main` detrás de B2, el mismo día.
4. **P2 genera las tools del OpenAPI vivo, no de los schemas de Zod**: E4 reemplaza Zod por Effect
   Schema módulo por módulo, y el OpenAPI es lo único que los dos stacks producen igual
   (`openapi-freshness` lo fija). `paraAgente` ya lee de ahí. Así P2 y E4 no se cruzan.
5. **P3 no depende de los tokens**: por loopback reenvía el `Authorization` que llegue, y hoy un JWT
   de developer alcanza para probarlo de punta a punta. El filtro por alcance se suma en P4.
6. **El gate de Effect se adelanta**: E1a arma solo los servicios que usa el piloto, y E2 mide sobre
   `dossier`. **E3 no arranca antes del gate**: si el dueño dice que no, HttpApi se cae con Effect, y
   el resto de la cadena sería trabajo tirado.

## 3 · Los carriles

Un **carril** es una línea de trabajo, un agente por vez, en su propio worktree, que commitea a
`main` al terminar cada tarea (`CLAUDE.md` §Worktrees). **Los carriles se reparten entre personas, no
al revés**: con dos personas, una lleva el carril A y la otra E + P; con tres, uno cada una. Quien
lleva A es **el dueño o alguien con acceso a Turso y Render**: sus tareas piden backups y deploys de
producción.

| Personas | Persona 1 | Persona 2 | Persona 3 |
|---|---|---|---|
| **Dos** | **A** (camino crítico) + P1 + cerrar M8 | **E** + **P** (sin P1) | — |
| **Tres** | **A** + cerrar M8 | **E** | **P** |

Con dos personas, P1 pasa al carril A porque es una migración (el backup lo hace el mismo que hace
el de B2) y porque la persona 2 ya lleva dos carriles. **Si el gate de E2 dice que no, la persona 2
pasa entera a P.**

### Carril A — auth y tokens: el camino crítico

Fuente: `PLAN-2026-12-01-stack-nuevo.md` R5 con D3, y `SPEC-701` R5 y §Verificación. Nivel 🟡; la
emisión y la comparación de tokens, 🔴.

| ID | Qué | Depende de | Hecho cuando | Tamaño |
|---|---|---|---|---|
| **B1** | **La costura**: `sesionDesde` devuelve una promesa, todavía con el JWT adentro, y sus usos (`authenticate`, `canAccessProject`) la esperan. Nadie más la toca esta semana | — | arnés intacto; `MATRIZ` sin cambios | ½ día |
| **B0** | Spike de `better-auth` 1.7.29 sobre una **copia** de la base: verifica un `passwordHash` bcrypt existente con `hash`/`verify` propios (cost 10), el adaptador de Kysely con el `LibsqlDialect` de hoy, la tabla `User` mapeada (no una segunda tabla de usuarios), el plugin `admin` con los cinco roles, `bearer`, y si `apiKey` cumple D5 | — | las respuestas en `SPEC-801`, con **D5 resuelta** | ½–1 día |
| **B2** | Better Auth detrás de la costura: la migración (sus tablas; con D5 = `apiKey`, también la suya y `AuditLog.canal`), las credenciales copiadas sin rehashear, `POST /auth/login` y los demás paths de M2-D5 delegan, rate limit del login con `trustedProxyHeaders` acorde a `TRUST_PROXY_HOPS=1` (D-045), `isActive` → revocar sesiones, `JWT_SECRET` → el secreto de Better Auth en los dos Blueprints (D-076). La web sigue con el token en `sessionStorage`. **B3 va en el mismo commit**: D-042 reescrita, regla 4 de `CLAUDE.md`, `apps/api/CLAUDE.md` | B0, B1, backup | **las cinco cuentas de cada red entran con su password de siempre**; `MATRIZ` intacta | 1½–2 días |
| **P4** | Tokens de agente según D5: prefijo `pnx_`, alcance `lectura`/`escritura`, vencimiento ≤ 90 días, revocación; `AuditLog.canal` (`web`/`agente`) y el `tokenId` puestos por el contexto, no por cada handler; el comando `agente:token`; `tools/list` filtra también por alcance | B0 (para escribirlo), B2 (para entrar a `main`) | token revocado → 401; el audit dice `agente` | 1 día |
| **P5** | `SPEC-701` §Verificación con Claude Code, en local con `ANCHOR_MODE=real` contra Preprod (D7) | P1, P3, P4 | el guion entero en verde, con el audit mirado | ½–1 día |
| **P1** *(con dos personas)* | Idempotencia (`SPEC-701` R3): tabla `IdempotencyKey` (migración), reclamo por `INSERT` en las tres altas (proyecto, unidades, invitaciones), la web manda la clave | — | doble clic y reintento con la misma clave no crean nada; mientras corre la primera, 409 | 1–1½ días |

**Si B0 encuentra un problema** (el `LibsqlDialect`, mapear `User` o `apiKey` que no cumple D5): P4
hace la tabla `AgentToken` de `SPEC-701` R5 sobre la costura de B1 y deja de esperar a B2. El MCP
llega igual; Better Auth sigue su camino sin estar en el crítico.

### Carril E — Effect y HttpApi

Fuente: `PLAN-2026-12-01-stack-nuevo.md` R2–R3 y el anexo de `SPEC-800`. `effect` y `@effect/*` con
versión exacta (4.1.7). La referencia es el `AGENTS.md` y `ai-docs/` que trae el paquete, no lo que el
agente sepa de la 3.x. Nivel 🟡.

| ID | Qué | Depende de | Hecho cuando | Tamaño |
|---|---|---|---|---|
| **E1a** | Los servicios que usa el piloto, con su Layer de producción y de test: `Config`, `Db` (**envuelve** `enLote`, `transicionar`, `anclarConReclamo` sin reescribirlos), `Clock`, `Audit`, `CurrentUser` (sobre la `sesionDesde` de B1); `ERROR_CODES` → errores con tag, mismos status y claves | B1 (solo para `CurrentUser`: el resto arranca hoy) | arnés intacto | 1 día |
| **E2** | El piloto: `casos.ts` de `dossier` de `Result` a `Effect.gen`. **La regla de salida del dueño**: líneas antes y después, tiempo de la suite, arranque. Si no le convence, el carril se frena acá y la app queda con Effect solo adentro, sin deuda | E1a | el dueño mira los tres números | ½ día |
| **E1b** | El resto de los servicios: `Storage`, `Anchor`, `Notify`; y los `casos.ts` de `disputas`, `encuestas`, `metricas` | E2 aprobado | arnés intacto | 1 día |
| **E3** | El HttpApi montado delante de Express (`makeHandler` + `FindMyWay`, como el anexo de `SPEC-800`), el middleware de seguridad sobre `CurrentUser` con la regla como anotación, el de errores con la forma de hoy, `maxFileSize`, el cliente fino de la web (D2) y `openapi-freshness` comparando semántica | E2 aprobado | un endpoint real servido por HttpApi con la `MATRIZ` intacta | 1–1½ días |
| **E4** | Los módulos sin estado, **un agente por módulo**: `dossier`, `disputas`, `encuestas`, `metricas`, `notificaciones`, `audit`. Cada uno: grupo de HttpApi en `shared` (por subruta, no por el índice), handlers de una línea, la ruta Express/oRPC borrada, sus métodos de `port.ts` por el cliente fino. **`profile`·`user`·`auth` no**: los toca B2 esta semana, y van después | E1b, E3 | por módulo: e2e de sus test IDs y coverage 100 | 1–1½ días en paralelo |
| **E5** | Los módulos con estado | E4 | la semana que viene | — |

### Carril P — la superficie del MCP

Fuente: `SPEC-701` R3 y R7. Nada de esto espera a las máquinas ni a los tokens. Nivel 🟡.

| ID | Qué | Depende de | Hecho cuando | Tamaño |
|---|---|---|---|---|
| **P0** | xmcp o `@modelcontextprotocol/server`, con los tres criterios de `SPEC-701` §R7 releídos con D6 (montado en Express, no en el HttpApi) y el (c) cumplido por el reenvío del header. Medio día como máximo; si no se cumplen, el SDK | — | la decisión escrita en `SPEC-701` §R7 | ½ día |
| **P2** | Las tools **generadas del OpenAPI vivo**: una por operación `lectura`/`libre` + el alta como única `ancla`, la clase de `meta.agente` o de `CLASE_DE_AGENTE_EN_EXPRESS`, anotaciones por clase, respuestas por `paraAgente`, errores por `errorParaAgente`, la lista de nombres fijada como literal en un test | — | el test de la lista y uno por clase | 1 día |
| **P3** | `/mcp`: Streamable HTTP sin estado, tools que llaman por loopback reenviando el `Authorization`, `tools/list` por rol, `MCP_HABILITADO` (default `false`, los dos Blueprints), fuera de CORS con validación de `Origin`, un span por tool, el limitador por `userId` | P0, P2 | `curl` a `/mcp` con un JWT de developer lista sus tools y ninguna `nunca` | 1½–2 días |
| **P1** *(con tres personas)* | Ver carril A | — | — | 1–1½ días |
| **P6** | *(Opcional)* el buyer de solo lectura: sus `GET` como tools | P3 | `tools/list` del buyer sin una sola mutación | ½ día |

## 4 · El orden en el tiempo

```
             Carril A (crítico)                    Carril E                          Carril P
Mié (hoy)    B1 ∥ B0                               E1a (sin CurrentUser)             P0 · P2
             backup + M8 (si la otra sesión llega)
Jue          B2 ∥ P4 (código) · P1                 E1a (CurrentUser) · E2 → GATE     P2 · P3
Vie          backup + migración B2/P4 · P5         E1b · E3 (si el gate dijo que sí) P3 · P6
Colchón      P5 si se corrió                       E4 (un agente por módulo)         —
```

**Sin sorpresas en B0, el MCP queda verificado el viernes.** Con una sorpresa, B2 se corre al lunes
y P4 sale igual el viernes por la tabla propia. Effect llega esta semana hasta E3; E4 es del
colchón. Si algo se tiene que caer, se cae **E4 antes que P5**: el MCP es lo que pidió el dueño, y
E4 no deja nada a medias.

## 5 · Lo que no se pisa

1. **Migraciones: esta semana son tres** (M8; P1; B2 con P4 si D5 = `apiKey`). **El número se asigna
   al pushear: el próximo libre**, con rebase justo antes. Hasta el push no está aplicada en ningún
   lado, así que renombrarla no es "editar una migración aplicada". Cada una sale con el backup de
   las dos bases del mismo día (`stack.md` §8b), y lo hace quien lleva el carril A.
2. **La costura de auth es una sola** (`sesionDesde`, después `CurrentUser`): la cambian B1 y B2, y
   nadie más. P3 y P4 reenvían el header; no leen el token.
3. **El carril M es dueño de `enLote`, `transicionar`, `anclarConReclamo` y `maquinas.ts`**; E1 los
   envuelve sin reescribirlos.
4. **`profile`·`user`·`auth` son de B2 esta semana**: E4 no los mueve.
5. **Archivos de todos** (`shared/src/errors.ts`, `platform/config.ts`, `render.yaml`,
   `render.mainnet.yaml`, `apps/web/src/api/port.ts`, `apps/api/src/app.ts`): solo se agrega, y se
   hace rebase antes de cada push. Una variable nueva va a los dos Blueprints o `render-config.test.ts`
   se pone rojo.
6. **`specs/README.md`:** cada carril toca solo sus filas de §La semana del 2026-12-02.
7. **Todo push a `main` despliega a mainnet** (Preprod suspendida): lo nuevo entra apagado
   (`MCP_HABILITADO=false`), y el deploy se sigue hasta `live` con el commit (`CLAUDE.md` §Commits).
   **B2 cambia el login de mainnet**: sale con el backup, y quien lo pushea entra con las cinco
   cuentas apenas queda `live`.
8. **Un worktree no trae `apps/api/.env`**: copialo del checkout principal o el e2e falla en el login.

## 6 · Lo que no entra esta semana

R1 (pnpm 11, Node 26, TS 7, Vite+) · R4 (Express sale; incluye medir el rewrite de Render) · R6
(React Aria, TanStack Form, Paraglide) · R7 (Postgres) · E5 · `profile`·`user`·`auth` en HttpApi ·
OAuth para claude.ai y ChatGPT (`SPEC-702`) · el MCP encendido en mainnet (pide el texto revisado por
un abogado, D-107) · `SPEC-222` (PWA) · la pasada manual de `SPEC-112`.

## 7 · Cómo arranca un agente con una tarea

1. `gh run list --workflow ci.yml --limit 1`: si `main` está rojo, eso primero.
2. Leé la fila de la tarea acá, su fuente (el plan o la spec del frente) y el `CLAUDE.md` del frente
   que toca. Nada más.
3. Worktree propio, `pnpm install`, `cp ../../../apps/api/.env apps/api/.env` (desde
   `.claude/worktrees/<nombre>`).
4. `pnpm precommit && git add … && git commit … && git push origin HEAD:main`, con el ID de la tarea
   en el commit (`[B1]`, `[P2]`, `[E1a]`) y su fila del README actualizada en el mismo commit.
5. CI hasta el verde, el deploy hasta `live` con el commit, y el worktree borrado.
