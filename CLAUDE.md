# CLAUDE.md

Lo transversal. Lo de cada frente vive en `apps/web/CLAUDE.md`, `apps/api/CLAUDE.md`,
`packages/cardano/CLAUDE.md` y `contracts/CLAUDE.md`, y se carga solo cuando tocás ese subárbol.

**Acá solo hay información vigente.** El porqué de cada decisión está en `DECISIONS.md`; el
argumento largo, en `specs/archive/`.

**Lo que falta y lo entregado están en [`ROADMAP.md`](ROADMAP.md), y solo ahí** (dueño, 2026-12-29).

# Evidencia

**La evidencia de M3** vive en [`specs/evidencia-m3/`](specs/evidencia-m3/README.md), en inglés:
si cambia un documento de trabajo de `specs/` que tiene versión ahí, se actualiza en el mismo commit
(y su PDF con `bash scripts/evidencia-pdf/generar.sh`). **La de M4**, solo los PDF que se envían, en
`specs/evidencia-m4/`; sus fuentes en `specs/evidencia-m4-fuentes/` (`bash scripts/evidencia-m4/generar.sh`).

---

## Contexto

**PropNexus** (Catalyst 1400106) — plataforma de ventas inmobiliarias en pozo: estructura el ciclo
de obra en **stages**, organiza **evidencia** (planos, permisos, actas, certificados) y ancla
**huellas criptográficas** (SHA-256/Merkle) en **Cardano** con timestamps. Off-chain: documentos,
PII y lógica de negocio. On-chain: solo commitments y TXIDs — **nunca valor**. Cuatro roles con
superficie propia: investor (INV), developer (DEV), notary (NOT), certifier (CER).

**El problema real.** Hoy es imposible verificar el estado de los procesos de aprobación de una obra
en pozo: la evidencia está dispersa en canales informales y nada garantiza que lo que se muestra hoy
sea lo que existía ayer. Esa opacidad ya causó daño económico real a compradores.

**Lo que NO hace.** No certifica, no valida y no decide nada. Solo puede sostener cuatro
afirmaciones: *este archivo tiene este hash* · *se registró en este momento* · *declara provenir de
esta autoridad externa* · *esta persona atestiguó haberlo revisado*. Si escribís copy, modelo o
validador que afirme algo más, está mal (D-026).

---

# Cómo se trabaja una pantalla

**El diseño ya está decidido: el trabajo es transcribirlo, no inventarlo.** El loop (captura → fila
de M2-D5 → componentes → endpoints → test IDs → `pnpm precommit` → commit) y sus cinco reglas están en
`apps/web/CLAUDE.md` §El loop, que se carga al tocar `apps/web`.

## Antes de empezar una superficie

| Vas a tocar | Leé primero |
|---|---|
| Cualquier pantalla | su captura + su fila de M2-D5 + `M2-D1` (permisos del rol) |
| Algo que muestre hash, TXID o Merkle root | `M2-D4` — los 10 patrones son **normativos** |
| Un componente | su ficha en `M2-D3 §Component Library` |
| Un endpoint | `M2-D5` §4-6 (path, test IDs, work stream) + `M2-D6` §9 |
| Un validador | `M1-D1` §Workflow + D-020 (FSM) + D-021 (nunca valor) |
| El modelo de datos | `M1-D2` + `M2-D1` §4 (matriz de permisos) + D-029 |

No leas los cuatro entregables por costumbre: son ~25k tokens. Abrí lo que la fila pide.

---

## Jerarquía de precedencia

- **Obligaciones (el *qué*): manda `docs/`.** Ninguna decisión puede reducir lo que debemos.
  **`docs/` es inmutable** — ni para corregir un error evidente (D-022).
- **Implementación (el *cómo*): `DECISIONS.md` > `CLAUDE.md` > `specs/`.**

Un desvío solo es legítimo si (a) el entregable se contradice internamente, (b) es un error de
redacción, o (c) seguirlo al pie contradiría una verdad del producto declarada por el dueño.
**Nunca por conveniencia ni por preferencia técnica.** Los desvíos vigentes están listados en
`DECISIONS.md`.

Ante contradicción entre documentos: gana el de mayor precedencia y el otro se corrige **en el mismo
commit**. Si la contradicción es con código, avisá antes de "arreglar" nada.

**Y antes de declarar que un entregable está mal: verificá que estás mirando el entregable.** Ya nos
pasó decidir contra una transcripción errónea (ver Trampas).

---

# Reglas duras (innegociables)

1. **Datos primero:** dinero jamás en float — montos en unidades enteras mínimas (lovelace como
   `bigint`; fiat en centavos). Timestamps en UTC. IDs opacos.
2. **Cero PII on-chain o en logs:** ni nombres, ni emails, ni URLs internas, ni nombres de archivo en
   metadata, datums o logs. Solo hashes y refs opacas. Strings de metadata ≤ 64 bytes.
3. **El hash es el ticket de entrada a la cadena de prueba** (D-027). Si un archivo tiene
   `sha256Hash`, termina anclado — o se muestra "Pendiente", **nunca** "Verificado".
4. **Passwords solo con bcrypt** (cost 10, D-046). El hash vive en `Account.password` (Better Auth,
   D-109) y lo escribe solo `guardarCredencial`. Jamás loguearlo ni devolverlo.
5. **Autorización en dos capas, siempre:** rol global (`requireRole`) + membresía por proyecto
   (`requireProjectAccess`). La matriz completa está en M2-D1 §4.
6. **Todo body se valida con Zod**, y el schema vive en `packages/shared` **antes** que el endpoint.
7. **Toda mutación relevante escribe `AuditLog`** (append-only) con actor, entidad, acción, timestamp.
8. **Idempotencia en todo lo que toca chain:** re-ejecutar un anclaje o una migración no duplica
   efectos.
9. **La FSM del stage es una sola** (D-020), en `packages/shared` y espejada en Aiken. Si cambia una,
   cambian las dos en el mismo commit.
10. **Uploads:** solo `application/pdf`, `image/jpeg`, `image/png` —el tipo **real**, por los primeros
    bytes, no el `Content-Type` que declara el cliente—; máximo `EVIDENCE_MAX_FILE_MB` por archivo y
    `EVIDENCE_MAX_FILES` por pedido, **los dos en `packages/shared/src/evidence-rules.ts`** (los importan
    la API y el front: no hay variable de entorno ni número a mano que tenga que coincidir). Un pedido es
    un lote (un bundle, un anclaje). Un archivo que falla la validación se rechaza **solo él** y vuelve en
    `rejected`; ninguno deja archivo huérfano, ni en disco ni en R2 (`SPEC-218`).
11. **`contracts/plutus.json` se commitea** tras cada `aiken build`; direcciones derivadas del
    blueprint, jamás hardcodeadas.
12. **Secrets solo por env.** Si ves una seed o una key commiteada: frená y avisá.
13. **Ningún validador custodia ni transfiere valor** (D-021).
14. **Cero strings hardcodeados en la UI** (D-025). Todo texto sale del diccionario; moneda, fecha y
    decimales con `Intl.*`. Default `es-AR` con voseo.
15. **El backend devuelve claves de traducción, nunca copy** (M2-D4 §8.2).
16. **Los hashes viajan completos al cliente.** La truncación 6+4 es de presentación y la hace
    `HashChip`. Los TXID son case-sensitive y viajan verbatim.
17. **Nunca mostrar una señal de prueba que no puedas sustanciar** (M2-D4 §6.2). Sin TXID, el estado
    es "Pendiente".

# Prohibiciones

- No inventar componentes, estados, endpoints ni superficies fuera de `docs/` — proponer, no improvisar.
- **Nunca "milestone" para una etapa de obra: es `stage`** (D-067). El riesgo sigue vivo porque los
  entregables usan la palabra y el código ya no. **Excepción:** los test IDs de M2-D5 se transcriben
  literales, incluso `INV-STAGE-MILESTONE-001`.
- No abrir un modal de verificación automáticamente (M2-D4 §6.3). Toda superficie de prueba es
  iniciada por el usuario; la única excepción es `AnchoringSuccessModal`.
- En el front, no hacer `fetch` fuera de `ApiPort`.
- No importar Lucid/Blockfrost fuera de `packages/cardano` (D-014).
- No migrar lógica de negocio on-chain: el backend es fuente de verdad del **registro** (D-007).
- **Mainnet solo en los servicios `-mainnet`** (`render.mainnet.yaml`); en local y en CI, nunca
  (D-013).
- **No editar migraciones aplicadas** — con la condición de D-063: mientras la única base sea local,
  el esquema se corrige editando el archivo y borrando la base. Con Turso vivo, se termina.
- No tocar `contracts/build/` ni editar `aiken.lock` a mano.
- No commitear `.env`, `apps/api/.data/` (las bases locales), `uploads/` ni artefactos de build.
- No "arreglar" tests cambiando contratos de API o esquema de DB para que pasen.
- **No editar nada dentro de `docs/`** (D-022).

---

# Estructura

```
apps/api          Express 5 + Kysely      → servicio en Render
apps/web          TanStack Router + Vite  → static site en Render (SPA; la PWA, en su rama: SPEC-222)
packages/shared   el contrato API↔web     → lo importan los dos
packages/cardano  AnchorPort              → lo importa la API
contracts/        Aiken · Plutus V3       → no se hostea, toolchain aparte
```

`packages/shared` es lo único que vuelve el drift **imposible** en vez de prohibido. `contracts/` no
está en el workspace pnpm a propósito: otro toolchain, otro lockfile, otra caché.

Cuatro `.md` en la raíz: **`README.md`** (entrada humana), **`CLAUDE.md`** (este), **`ROADMAP.md`**
(lo que falta y lo entregado) y **`DECISIONS.md`** (las restricciones). El registro de specs en
`specs/README.md`; los entregables en `docs/`, mapeados
en `specs/entregables.md`.

| Qué | Dónde |
|---|---|
| Lo que falta, quién lo tiene y lo entregado | `ROADMAP.md` |
| Obligaciones, la vara de aceptación | `docs/` (inmutable) |
| Qué archivo de `docs/` es qué entregable | `specs/entregables.md` |
| Qué obliga una decisión | `DECISIONS.md` |
| Por qué se decidió (argumento largo) | `specs/archive/` |
| Reglas y trampas de un frente | `<frente>/CLAUDE.md` |
| Invariantes de una rebanada | `specs/SPEC-NNN` |
| Stack, versiones e infraestructura | `specs/stack.md` |
| Lo que falló en tests, pruebas y CI | `specs/FALLAS-de-tests-y-ci.md` |
| Deploy, rollback e incidentes | `specs/RUNBOOK-deploy.md`; los de mainnet, `specs/RUNBOOK-incidentes-mainnet.md` |
| La evidencia de la entrega de M3, en inglés y por ítem de Catalyst | `specs/evidencia-m3/` |

# Stack

Express 5 + oRPC + Effect HttpApi + Better Auth en la API; TanStack Router + Vite (SPA) en la web;
Zod y Effect Schema en `shared`; Kysely sobre SQLite y Turso; Lucid Evolution con Blockfrost o Koios
(D-111); Aiken v1.1.21, Plutus V3. **Las versiones, qué corre y qué está solo decidido viven en
`specs/stack.md` y solo ahí** (D-034). Red: **Preprod** en `render.yaml`; **Mainnet** solo en
`render.mainnet.yaml` (D-013).

---

# Niveles de autonomía

| Nivel | Qué cubre | Cómo se trabaja |
|---|---|---|
| 🟢 Verde | Componentes según M2-D3, superficies según M2-D5, tests, docs, seeds | El LLM implementa directo |
| 🟡 Amarillo | Migraciones, auth/permisos/guards, `packages/cardano`, archivos/S3, CI/deploy, **validadores Aiken** | El LLM implementa y prueba de verdad; el humano revisa línea por línea sobre el commit |
| 🔴 Rojo | Claves y firmas, `SERVICE_WALLET_PRIVATE_KEY`, hashing y construcción de commitments | El humano lidera; el revisor debe poder explicar cada línea sin mirar el chat |

Si dudás del nivel, es el más alto de los dos.

**Con los tests en verde y todo documentado, se pushea a `main` y se despliega sin preguntar**
(dueño, 2026-12-15): también lo 🟡, el merge de un PR y el deploy que Render no creó. Lo que se
prueba antes no cambia (el `precommit`, el backup de producción, los comandos literales de un
cambio de Blueprint). Lo 🔴 lo sigue liderando el humano.

# Cómo se trabaja con el dueño

**Lo único que vale es lo escrito en los `.md` del repo.** El agente no usa memoria propia: lo que
aprende se escribe en el `.md` que corresponde, en el mismo commit que lo causa.

- **Verificá contra el código, no contra los documentos.** `DECISIONS.md`, `specs/` y estos
  `CLAUDE.md` se desactualizan solos: medí o reproducí antes de afirmar. Si un documento y el código
  difieren, contá cuántas piezas sostienen cada lado —un test con nombre explícito es intención— y
  corregí el que perdió en el mismo commit.
- **El SOM de Catalyst manda sobre `DECISIONS.md`, este archivo y `specs/`, y los entregables de M2
  y M3 mandan sobre el SOM** (dueño, 2026-09-09). Antes de construir algo "porque lo pide el SOM",
  buscá si una captura o una fila de M2-D5 lo muestra; si el diseño lo contradice, gana el diseño y
  lo que se ajusta es cómo se reporta el criterio.
- **Hasta tres sesiones en paralelo, una por carril** (§Sesiones en paralelo). Dentro de una
  sesión, sin subagentes ni skills que el dueño no haya pedido: cada uno arranca en frío y relee.
- **Un hecho, un lugar.** El resultado y el detalle van a la spec del tema; `ROADMAP.md` lleva
  una línea de lo entregado con el enlace; `DECISIONS.md` solo si obliga algo nuevo; `stack.md`, el RUNBOOK
  o un `CLAUDE.md` solo si cambia cómo se opera o aparece una trampa. Repetir lo mismo en cinco
  `.md` cuesta en cada commit y se desincroniza.
- **Lo que falla en un test, una prueba o CI se anota** apenas se ve en
  [`specs/FALLAS-de-tests-y-ci.md`](specs/FALLAS-de-tests-y-ci.md), aunque se arregle en el momento
  (dueño, 2026-12-22): una línea, con la causa comprobada o "sin confirmar".
- **Comentarios mínimos**: ninguno que narre historia. La historia va al commit.
- **Coverage 100 en las cuatro partes TypeScript, sin `v8 ignore`** (dueño, 2026-10-22): una rama
  que no se alcanza se prueba o se saca. Saltear es el último recurso, y lo decide el dueño.
- **Los entregables van en inglés**: el `README.md` raíz, `specs/evidencia-m3/` y lo que generan
  `docs:api`/`docs:openapi`. Los datos reales (etapas en es-AR, logs) no se traducen. El resto del
  repo, en castellano.
- **Specs acotadas e independientes**, pero una larga antes que varias partidas a la fuerza: el costo
  que importa es el de implementar. Cada spec nueva se registra en `specs/README.md` en el mismo
  commit.
- **Nada de infraestructura para problemas futuros.** Antes de un cron, un worker, un servicio o un
  secreto nuevo: ¿el problema existe hoy?, ¿qué secreto permanente pide?, ¿despierta el free tier?
  Si es futuro, alcanza con documentar el comando a mano.
- **Docker y el entorno del e2e no se arman a mano** (dueño, 2026-12-29): `test:s3`, `test:yaci`,
  `pnpm e2e:aislado` y `scripts/con-docker.sh` abren lo que falta y lo cierran. Varias pruebas con Docker van en
  **una** llamada a `con-docker.sh`. Si una prueba pide un paso manual o falla dos veces por el entorno, se arregla
  el script y no se repite el intento; la salida va a un archivo, no a un `grep` que puede comerse el error.
- **Al terminar las pruebas se cierra todo lo que se abrió** (dueño, 2026-12-18): contenedores, Docker
  Desktop, servidores locales, navegadores y procesos en segundo plano. Se comprueba que cerró, por
  proceso y por puerto, antes de dar el trabajo por terminado: `docker info` falla aunque la app siga
  abierta, y lo que vale es `pgrep -f /Applications/Docker.app/` vacío. Solo lo que abrió la sesión: lo
  del dueño no se toca. Si algo queda prendido, se avisa arriba y solo, no al final de otro párrafo.
- **La librería no decide el diseño.** Si Lucid impone una forma, se toca código. Y antes de
  arreglar, preguntá si el problema debía existir.
- **Material de wallet, siempre fresco y fuera del repo**, y se le avisa al dueño para que lo guarde.
- **Antes de pushear un cambio de `render.yaml` o `render.mainnet.yaml` sobre un servicio
  desplegado, reproducí su `buildCommand` y su `startCommand` literales**: `pnpm verify` no los
  corre.
- **Producción se toca con backup verificado antes** (`specs/stack.md` §8b) y nada se borra en la
  misma sesión en que se reemplaza.

# Commits y ramas

`<tipo>(<scope>): <descripción en imperativo, minúscula, sin punto final> [<REF>]`

- **Tipos:** `feat` · `fix` · `refactor` · `test` · `docs` · `chore` · `perf` · `db`
- **Scopes:** `web` · `api` · `db` · `shared` · `cardano` · `contracts` · `ci` · `repo`
- **REF:** el ID de M2-D5 cuando aplique (`[M3-FE-18]`, `[INV-BUY-LIST-001]`), la tarea (`[E4]`) o la
  decisión (`[D-065]`)

Un commit = un cambio lógico · el cuerpo explica el *por qué* · `BREAKING CHANGE:` si rompe contrato
de API o esquema on-chain. **`main` es la rama de integración y no hay PRs** (D-030).

**Producción corre siempre el último commit de `origin/main`, y no quedan commits locales** (dueño,
2026-12-15): cada commit sale en el mismo comando que lo crea, todo push a `main` corre CI y, en
verde, despliega los cuatro servicios de Render (sin `buildFilter`).

**El ciclo, siempre igual:**

1. **`pnpm precommit && git add <archivos> && git commit … && git push`**, en un solo comando, con
   `&&` y **sin pipes ni `;`**: un `| tail` se come el código de salida y ya dejó commitear un rojo.
   `precommit` (Biome, test IDs, typecheck, los tests de lo que cambió, el coverage de `shared` si se tocó y el de la API si se borró un archivo suyo, el lockfile
   y Aiken si se tocó `contracts/`) imprime
   una línea por paso y, si falla, solo los errores. Va antes del `git add` porque Biome reescribe. Corre a la vez
   lo que no depende entre sí y tarda unos 25 s: **un paso nuevo se suma ahí en paralelo, y se mide**.
2. **La suite entera corre una vez por cambio, y es en CI** (dueño, 2026-12-18). Mientras trabajás, solo
   el archivo de test que tocás (`pnpm --filter <paquete> exec vitest run <archivo>`). `precommit` corre
   los tests que cambiaron y los que importan directo lo cambiado, una vez: no se repite a mano.
   La excepción es borrar un archivo de `apps/api`: puede dejar sin probar uno que no cambió, así que ahí
   `precommit` corre la suite entera de la API con coverage.
   **El coverage de la API, la web y cardano, build, audit, Semgrep y el e2e completo son de CI**; en local
   solo para reproducir un rojo de CI. El e2e local, solo si el cambio toca `apps/web` o un endpoint
   que la web usa, y filtrado: `pnpm e2e -g "<TEST-ID>"`.
3. **CI hasta el verde** (`gh run watch <id> --exit-status`, en background). **Si queda rojo,
   arreglarlo es lo siguiente:** Render no despliega sin su verde (`checksPass`), y lo que se
   commitee encima tampoco sale.
4. **El deploy hasta `live` con el commit, en los cuatro servicios y en cada push**: el checklist (el
   `curl` a `/health` apenas termina CI, seguir cada servicio por commit, el deploy que no se creó)
   está en `specs/RUNBOOK-deploy.md` §2, y lo corre entero `bash scripts/seguir-deploy.sh` (en background,
   apenas se pushea). **El trabajo termina cuando producción corre el commit.**

**Al arrancar una sesión, lo primero es la última corrida de `main`**
(`gh run list --workflow ci.yml --limit 1`): si está roja, se arregla antes de empezar otra cosa.

**Un commit que no toca código no necesita `precommit`**: todo archivo staged es `.md`, imagen,
`.pdf`, `.csv`, `.log`, `.txt`, video o subtítulo, salvo lo que cae en `docs/`. Igual corre CI y se
despliega, como cualquier otro.

**La documentación viaja con el código que la causa, en el mismo commit.** Un `docs(...)` suelto es
legítimo solo cuando el cambio **es** documentación. No se junta trabajo local "para pushear al
final". El porqué de estas reglas, en
[`specs/archive/CLAUDE-argumentos-de-las-reglas-2026-09-20.md`](specs/archive/CLAUDE-argumentos-de-las-reglas-2026-09-20.md).

# Comandos

```bash
pnpm install                      # bootstrap del workspace
pnpm dev                          # web + api en paralelo
pnpm precommit                    # antes de cada commit: Biome, typecheck incremental, los tests cambiados y los que importan directo lo cambiado
pnpm verify                       # app TS: lint + typecheck + testids + tests con umbral de coverage + build
pnpm contracts:verify             # Aiken: fmt + check + build
pnpm verify:all                   # las dos, encadenadas
pnpm lint:fix                     # Biome arregla lo mecánico

pnpm --filter web test:a11y                   # axe después de cada test de apps/web (SPEC-112)
pnpm e2e:aislado <archivo o -g "TEST-ID">     # e2e con base recién sembrada y puertos propios; limpia al salir
pnpm --filter @plataforma/api test:s3         # storage contra MinIO real; abre y cierra Docker solo
pnpm --filter @plataforma/cardano test:yaci   # anclaje contra un nodo Cardano real; abre y cierra Docker solo
bash scripts/con-docker.sh <comando>          # cualquier otra prueba con Docker
node contracts/scripts/rechazos-mutantes.mjs  # cada chequeo del validador tiene un test que lo defiende (SPEC-017)
node contracts/scripts/rechazos-trazas.mjs    # cada `expect` del validador, contra el test que aborta en él
docker compose -f compose.dev.yml up -d       # solo si querés la infra levantada aparte
```

**TypeScript y Aiken no se mezclan:** distinto toolchain, distintos artefactos, distintos modos de
falla. El CI los corre en jobs separados y en paralelo, uno por cosa. `test:s3`, `test:yaci` y los dos scripts de
`contracts/scripts/` **no corren en CI**: los dos primeros levantan infraestructura, y los scripts
corren `aiken check` una vez por mutante (varios minutos). Se corren a mano. `test:a11y` tampoco,
pero por otra razón: `SPEC-112` decidió que ninguna capa de accesibilidad bloquee todavía.

Los comandos por frente (`db:migrate`, `db:seed`, `e2e`) están en el `CLAUDE.md` de cada uno.

---

# Sesiones en paralelo

**Hasta tres sesiones a la vez, una por carril** (dueño, 2026-12-04). Qué tarea tiene cada una y qué
archivos son comunes, en [`ROADMAP.md`](ROADMAP.md).

- **El checkout principal es de una sola sesión.** Las demás, en su worktree:
  `bash scripts/carril.sh abrir <nombre> <n>` (n = 1, 2 o 3) lo crea desde `origin/main`, instala,
  copia `apps/api/.env`, corre los puertos `n×100` (API en `8787+n×100`, web en `3000+n×100`) y
  siembra su propia base. Dos sesiones en un mismo árbol se pisan: Biome reescribe todo y el
  typecheck ve lo que la otra tiene a medio hacer.
- **Tomar una tarea** y cerrarla: `ROADMAP.md` §Pendiente. Antes, `git pull`: si ya dice `▶`, es de otra sesión.
- **Push:** `git pull --rebase origin main` justo antes; si trajo algo, `precommit` otra vez. Desde un
  worktree, `git push origin HEAD:main`. Dos pushes seguidos cancelan el CI del primero
  (`cancel-in-progress`): sale con el segundo, que lo incluye.
- **`git add` con nombres, nunca `-A` ni `.`**: en el árbol puede haber cambios de otra sesión.
- **Cerrar:** `bash scripts/carril.sh cerrar <nombre>` borra worktree y rama si todo está en
  `origin/main`, y se niega si queda algo sin commitear o sin pushear. En local queda solo `main`.
- **No tocar un worktree ni una rama que no abriste vos**: puede ser trabajo en curso de otra sesión.
- **El checkout vive fuera de `Documents` y `Desktop`** (dueño, 2026-12-29): macOS las sincroniza con iCloud, y
  cada `dist`, base de prueba o `node_modules` que cambia le cuesta CPU a todo lo demás.
- **Disco:** ~750 MB por worktree; el script no abre uno con menos de 5 GB libres. Las cachés
  (`~/.npm`, el store de pnpm, `~/.cache/*`) se limpian sin preguntar; las imágenes de Docker con
  nombre (`yaci-cli`, `yaci-devkit`, `silo`, `postgres`) no: son de `compose.dev.yml` y los tests.

---

# Trampas transversales

Una línea cada una; la de un frente va en su `CLAUDE.md`. La narración de cada una está en el commit
que la arregló (las anteriores al 2026-10-01, en
[`specs/archive/CLAUDE-subarboles-hasta-2026-10-01.md`](specs/archive/CLAUDE-subarboles-hasta-2026-10-01.md)).

- **Las capturas de M2-D2 tienen datos mock**: lo normativo es la estructura, no los valores (la 55
  casi nos hace modelar stages por unidad, contra D-029).
- **Antes de declarar mal un entregable, verificá que es el entregable**: el paquete canónico de M1
  es `M1-D2-Architecture-and-Data-Models/`, no los `.puml` regenerados desde los PDF.
- **Grepear solo `*.md` esconde entregables**: hay obligaciones en `.csv`.
- **Los códigos de entregable colisionan entre milestones**: citá siempre `M2-D1 §4`, no `D1`.
  `M2-D5`/`M2-D6` son de Milestone 2 aunque vivan en la carpeta de M3.
- **Los PDF no se leen con la herramienta de lectura** (falta `pdftoppm`):
  `qlmanage -t -s 1800 -o <dir> archivo.pdf`.
- **Un verificador dentro del corpus que verifica se encuentra a sí mismo**: antes de agregar uno,
  preguntá si no conviene cambiar la forma de lo verificado (D-053).
- **Editar un `package.json` sin `pnpm install` da un verde falso.**
- **`pnpm.overrides` solo se aplica porque `packageManager` pinea pnpm 9.15.0**: el día que suba a
  10+, los overrides van a `pnpm-workspace.yaml` en el mismo commit, o se ignoran en silencio.
- **Una variable nueva de la API va al schema de `apps/api/src/platform/config.ts` y a los dos
  Blueprints** (`render.yaml` y `render.mainnet.yaml`), o `apps/api/test/render-config.test.ts` se
  pone rojo (D-076): también si se lee `process.env` suelto.
- **CI corre lo que `verify:all` no** (e2e, audit, el smoke del `startCommand`, Semgrep, el diff de
  `plutus.json`): un verde local no es el verde de CI.
- **Las capturas del developer no coinciden en el header**: gana D-074, no la captura.
- **Un worktree hecho a mano no trae `apps/api/.env`** (está ignorado) y el e2e falla en el login con
  *"No se pudo conectar con la API"*: `scripts/carril.sh` lo copia.
- **Un workflow manual o programado publica su check en el commit donde corre** (`evidencia-e2e.yml`,
  `reconcile.yml`): si ese commit todavía espera su deploy y el workflow falla, Render no lo despliega.
