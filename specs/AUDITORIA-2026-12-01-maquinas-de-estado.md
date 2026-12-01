# AUDITORÍA 2026-12-01 — Las máquinas de estado

> Medido contra `bedd864`. Inventario de toda máquina de estados del código, explícita (hay una tabla
> de transiciones) o implícita (un `status` que algún `UPDATE` cambia), los estados inválidos que el
> código actual puede alcanzar —por concurrencia, por un reintento o por un proceso que muere a
> mitad de camino— y una propuesta para volverlas explícitas. **No es una spec:** lo que se adopte
> se abre como `SPEC-NNN` con su fila en [`README.md`](README.md). El estado de cada hallazgo vive
> ahí, no acá.

## 1. Inventario

| # | Máquina | Tipo | Tabla de transiciones | Quién la hace cumplir | Restricción en la base |
|---|---|---|---|---|---|
| 1 | `Stage.state` | **explícita** | `STAGE_TRANSITIONS` (`packages/shared/src/stage.ts:9`), espejada en `valid_transition` (`contracts/lib/propnexus/fsm.ak`) | `transitionStage` (`canTransition` + CAS `WHERE state = <previo>`), el validador on-chain y `SimulatedAnchor` | ninguna (`state` es `text` libre) |
| 2 | El hilo on-chain del stage | **explícita** (on-chain) | la misma FSM, y el datum la lleva | el validador `stage.ak`: `STALE_DATUM` si el datum que se gasta no es el vivo | — |
| 3 | `OnChainEvent.status` × `txid` × `outputRef` | implícita | ninguna | cada escritor por su cuenta: `anchorEvent`, `enviar`, `reconciliar`, `repararHilosSospechosos` | `CHECK (txid IS NULL OR network IS NOT NULL)`, `UNIQUE(txid)`, `UNIQUE(stageId, eventIndex)` |
| 4 | `Dossier.status` | **explícita, pero la tabla no gobierna** | `DOSSIER_TRANSITIONS` (`packages/shared/src/dossier.ts:24`); **ningún código de producción la usa** | `esperaAlNotary` (`rules.ts`) y su copia en SQL (`queries.ts`) | `UNIQUE(unitId)` |
| 5 | `Invitation.status` (compra) | implícita | ninguna | aceptar: `UPDATE … WHERE status='pending'` en un `enLote`. Rechazar: **leer y después escribir** | ninguna |
| 6 | `Unit.status` | implícita | ninguna | crear invitación, aceptar y rechazar, cada uno con su `UPDATE` | `Contract.UNIQUE(unitId)` |
| 7 | `CertifierInvitation.status` | implícita | ninguna | `responderInvitacion`: reclamo condicional + audit y membresía en el mismo lote | índice único parcial `WHERE status='pending'` |
| 8 | `Dispute.status` (+ `outcome`) | implícita | ninguna | `reclamarResolucion`: `WHERE status='Open'` en un lote con su audit | ninguna |
| 9 | `Project.status` | **enum sin máquina** | — | nace `planning` (`developer.routes.ts:149`) y nada lo cambia | ninguna |
| 10 | `Dossier.shareToken` | implícita (null → token) | — | `reclamarToken`: `WHERE shareToken IS NULL` | `UNIQUE(shareToken)` |
| 11 | Web: `EstadoUbicacion` | explícita (unión de TS) | `developer.project.new.tsx:41` | el componente | — |
| 12 | Web: alta de proyecto en dos pasos | implícita (`creadoId`) | — | `developer.project.new.tsx`: si la portada falla, el proyecto ya existe | — |

`PaymentAttestation` no es una máquina (existir es haber liberado), pero depende de la 1: solo se
crea con el stage `Completed`, que es terminal. Con eso la guarda alcanza.

### 1.1 Los diagramas

**Stage (1 y 2).** Cuatro estados, `Completed` terminal. A `Completed` solo llega un stage crítico
con evidencia atribuida.

```
Pending ──► InProgress ──► Completed
               ▲   │
               │   ▼
             Observed
```

**OnChainEvent (3).** Los estados reales son combinaciones de tres columnas, no los tres valores de
`status`:

| Estado real | `status` | `txid` | `outputRef` | Lo escribe |
|---|---|---|---|---|
| Declarado | `Pending` | null | null | `recordOnChainEvent`, `eventoPendiente` |
| Enviado | `Pending` | sí | sí (hilo) / null (metadata) | `anchorEvent`, `enviar` |
| Confirmado | `Confirmed` | sí | ídem | `anchorEvent`, `enviar`, `reconciliar` |
| Fallido | `Failed` | null | null | el `catch` de `anchorEvent`/`enviar` |
| Reparado | `Pending` | sí | sí | `repararHilosSospechosos`, desde un `Failed` o un Declarado |
| Reclamo vencido | `Pending` | null | null, con más de 10 min | solo lo reconoce `anclarEvidenciaUnaVez` |

```
Declarado ──► Enviado ──► Confirmado
    │                         ▲
    ▼                         │ (reconciliar)
 Fallido ──(reparar)──► Enviado
```

**Dossier (4).** `rejected` con otro hash **se lee** `compiled`; ninguna lectura lo escribe
(SPEC-615).

```
compiled ──► signed (terminal)
    │           ▲
    ▼           │ (si cambió el hash: firmar desde rejected también vale)
 rejected ──────┘
```

**Invitación y unidad (5 y 6)**, que se mueven juntas:

```
Unit:        available ──(invitar)──► reserved ──(aceptar)──► sold      delivered: nadie lo escribe
                 ▲                        │
                 └──────(rechazar)────────┘
Invitation:  pending ──► accepted | declined
```

**CertifierInvitation (7)**: `pending → accepted | declined`. **Dispute (8)**: `Open → Resolved`,
con `outcome ∈ {ReInspectionAgreed, RefundAgreed, Dismissed}`. Las dos están bien guardadas: un
reclamo condicional y lo que depende de él en el mismo lote.

## 2. Estados inválidos alcanzables

"Reproducido" quiere decir que lo vi en la base de tests: con un test que fuerza el intercalado (una
compuerta que frena una escritura hasta que la otra request termina), sin tocar el código de
producción. "Por código" quiere decir que el camino se lee en el código pero no lo reproduje.

### H1 — El stage avanza sin su evento y el hilo queda desfasado para siempre · alta · reproducido

`transitionStage` hace el CAS sobre `Stage` y **después**, en sentencias aparte, calcula
`eventIndex = max + 1` (`recordOnChainEvent`) e inserta el evento. `eventoPendiente`
(`anchoring.ts`) calcula el mismo `max + 1` para los `EVIDENCE_ANCHOR` del stage. Si un anclaje de
evidencia inserta entre la lectura y la escritura de la transición, el índice único
`(stageId, eventIndex)` rechaza la transición **después de que el stage ya cambió**.

Visto: `transitionStage(InProgress → Observed)` tiró `UNIQUE constraint failed:
OnChainEvent.stageId, OnChainEvent.eventIndex`. El stage quedó `Observed`, sin ningún evento
`→ Observed` y sin su `AuditLog`. La transición siguiente devolvió `ok: true` con el anclaje
`Failed` (`STALE_DATUM`: el hilo sigue en `InProgress`).

Desde ahí, **toda transición del stage falla**, y ninguna herramienta automática lo ve:
`hilosSospechosos` busca eventos sin `txid`, y acá no hay evento; `retry-anchor` solo sirve en
`Pending`. La única salida es `scripts/repair-thread.ts` a mano.

Lo mismo pasa sin concurrencia si el proceso muere entre el CAS y el insert: Render reinicia en
cada deploy y duerme el servicio en el free tier.

El disparador es de uso normal: el developer sube evidencia a un stage `InProgress` mientras el
certifier lo observa o lo cierra.

### H2 — Un anclaje de transición `Failed` no tiene salida, y arrastra a los siguientes · alta · por código

Si una transición queda `Failed` (Blockfrost caído, el puerto todavía no listo, o la carrera de
abajo), el registro queda un paso adelante del hilo. La transición siguiente arma `previous` con el
estado de la base, el validador lo rechaza con `STALE_DATUM`, y queda `Failed` también. No existe
un reintento para `STAGE_TRANSITION`. `repararHilosSospechosos` solo cubre el caso en que la tx sí
salió y su `txid` no se escribió, y solo si hay un evento posterior.

**La carrera.** Dos transiciones seguidas sobre el mismo stage: la segunda lee `cabezaDelHilo`
mientras la primera todavía está anclando (4,2 s medidos en Preprod, `README` Fase 1 ítem 3). Gasta
la cabeza vieja con un datum que no es el vivo, y queda `Failed`.

### H3 — `repararHilosSospechosos` empareja por `toState` · media · por código

Reconoce un sospechoso cuando `vivo.datum.state === sospechoso.toState`. Con un ciclo
`InProgress ⇄ Observed`, dos sospechosos con el mismo `toState` coinciden con la misma cabeza. El
primero, el más viejo, se lleva el `txid` y el `outputRef`, aunque la tx sea del más nuevo. El
segundo choca contra `UNIQUE(txid)`, y la excepción corta la tanda: el `UPDATE` no está dentro de
un `try`.

### H4 — Rechazar pisa una aceptación: venta con la invitación `declined` y la unidad `available` · alta · reproducido

`decline` lee la invitación, chequea `pending` con un `if` y escribe `declined` sin
`WHERE status='pending'`. Después pone la unidad en `available` sin ninguna condición. Si entre la
lectura y la escritura gana la aceptación:

Visto: aceptar `201`, rechazar `204`, invitación `declined`, unidad `available` con `investorId`,
`Contract` y `Dossier`. La unidad aparece disponible, admite otra invitación, y esa invitación nunca
se puede aceptar (`UNIT_NOT_AVAILABLE`, porque el contrato existe).

### H5 — Rechazar una invitación de una unidad vendida la vuelve a poner `available` · alta · reproducido (determinista)

Con dos invitaciones `pending` sobre la misma unidad (H6), aceptar una y rechazar la otra deja la
unidad vendida en `available` con `investorId`. No hace falta ninguna carrera: es lo que hace el
código.

### H6 — Dos invitaciones `pending` sobre la misma unidad · media · reproducido

Crear una invitación lee `Unit.status`, inserta la invitación y recién después hace
`UPDATE Unit SET status='reserved'`, sin `WHERE status='available'`. Dos pedidos a la vez dan dos
`201`, y ningún índice lo impide: `Invitation_unitId_idx` no es único. Si el proceso muere entre el
insert y el update, queda una invitación `pending` con la unidad `available`.

### H7 — Entra evidencia a un stage `Completed`, y su root deja de ser el anclado · media · por código

`rechazarStageAntesDeRecibir` mira el estado **antes de recibir el cuerpo**, y el insert no lo
vuelve a mirar. Una subida de varios MB tarda segundos; si en ese rato el certifier cierra el stage,
la evidencia entra igual y `crearBundle` crea un bundle nuevo. `ultimoBundlePorStage` lo usan el
dossier, los certificados del certifier y la pantalla del investor, así que desde ahí muestran un
root que no es el del datum `Completed`. La regla 3 se sostiene (el archivo se ancla por su cuenta),
pero la afirmación *"este es el root con el que se cerró"* deja de ser cierta.

### H8 — Editar la identidad del stage con el mint en vuelo · media · por código

`PATCH /stages/:id` permite cambiar `sequenceOrder` o `validationCritical` si
`cabezaDelHilo(id) === null`. Eso es cierto mientras el mint está en vuelo (18,5 s medidos en el
alta de proyecto) y también si la tx salió pero su `outputRef` no se escribió. En los dos casos el
datum on-chain y la fila difieren: toda transición falla con `STALE_DATUM`, y `retry-anchor`
responde `THREAD_ALREADY_ON_CHAIN`.

### H9 — El notary firma un hash que no vio · media-alta · por código

`POST /notary/dossiers/:id/sign` no recibe el `masterHash` que el notary revisó: el servidor
recalcula y firma lo vigente en ese momento. El hash incluye la evidencia, las liberaciones y los
`txid`. Si algo de eso cambia entre que se abre la pantalla y se toca *Firmar*, la firma atestigua
artefactos que nadie revisó. Es la cuarta afirmación del producto (*"esta persona atestiguó haberlo
revisado"*, D-026).

### H10 — `signed`, `accepted` o `released` con el anclaje `Failed`, sin reintento · media · por código

`anclarConReclamo` reclama primero y ancla después, como corresponde. Pero si el anclaje falla, el
reclamo queda y el evento `Failed` también:

- Firmar de nuevo devuelve `firmaExistente` (200) sin reanclar.
- Liberar de nuevo devuelve la `previa` (200) sin reanclar.
- La aceptación ya no se puede repetir.

La UI muestra "Pendiente" para siempre (la regla 17 se cumple), pero nada lo resuelve. La evidencia
sí tiene reintento (`anclarEvidenciaUnaVez`, que no cuenta un `Failed` como vivo).

### H11 — Eventos `Pending` sin `txid` eternos · baja · por código

Si el proceso muere entre el insert del evento y la escritura del recibo, el evento queda Declarado
para siempre. Solo `anclarEvidenciaUnaVez` le pone vencimiento (10 min). Para los demás,
`reconciliar` no lo mira (filtra `txid is not null`), y `hilosSospechosos` solo cubre transiciones
con un evento posterior.

### H12 — La base no conoce ningún dominio de estado · baja (hoy) · por código

Ningún `status`/`state` tiene `CHECK`. Lo que hoy impide estas combinaciones es solo código:

- `Confirmed` sin `txid` o sin `blockTimestamp`
- `Failed` con `txid`
- `Resolved` sin `outcome`
- `Completed` sin `certifiedAt`
- `sold` sin `investorId` o sin `Contract`
- un string fuera del enum

H4 y H5 muestran que ese código ya se equivocó.

### Además

- **Estados muertos.** `Unit.delivered` y `Project.status ∈ {in_progress, delayed, completed}` están
  en el contrato y nada los escribe. No es un bug, pero una pantalla que los filtre nunca va a
  mostrar nada.
- **`DOSSIER_TRANSITIONS` no gobierna.** La regla real está escrita dos veces (`esperaAlNotary` en TS
  y en SQL) y la tabla tercera solo la lee un test. Es el mismo riesgo de deriva que la regla 9 evita
  para el stage.
- **Los tests de carrera con `Promise.all` no garantizan el intercalado.** Las mismas carreras de
  H4, H6 y H1, lanzadas con `Promise.all` 10 veces cada una, **no se dieron ninguna vez** en local.
  Con la compuerta se dieron siempre. Un test de concurrencia en verde no prueba que la carrera haya
  ocurrido.

## 3. La propuesta

Lo que sigue respeta lo vigente:

- sin transacciones interactivas (SPEC-618): un reclamo es una escritura condicional, y lo que
  depende de él va en el mismo `enLote` con `changes()`;
- la FSM del stage es una sola, espejada en Aiken (regla 9);
- sin proceso de fondo mientras D-077 siga en pie (ver P5).

Nivel 🟡 salvo donde se indica.

### P1 — Toda máquina es un dato en `packages/shared`

Una forma única para todas:

```ts
// packages/shared/src/maquinas.ts
type Maquina<E extends string, V extends string> = Readonly<
  Record<V, { desde: readonly E[]; hacia: E }>
>;

export const INVITACION = {
  aceptar: { desde: ["pending"], hacia: "accepted" },
  rechazar: { desde: ["pending"], hacia: "declined" }
} as const satisfies Maquina<InvitationStatus, string>;

export const UNIDAD = {
  reservar: { desde: ["available"], hacia: "reserved" },
  vender: { desde: ["available", "reserved"], hacia: "sold" },
  liberar: { desde: ["reserved"], hacia: "available" }
} as const satisfies Maquina<UnitStatus, string>;
```

`STAGE_TRANSITIONS` se queda como está (es el espejo de Aiken), y el resto se escribe igual:
`OnChainEvent`, `Dossier` (reemplaza a `DOSSIER_TRANSITIONS`), `CertifierInvitation` y `Dispute`.

### P2 — Un solo escritor por máquina: la transición es el `WHERE`

```ts
// apps/api/src/platform/transicion.ts
export const transicionar = (e, maquina, { tabla, id, evento, set = {} }) =>
  e.updateTable(tabla)
    .set({ status: maquina[evento].hacia, ...set })
    .where("id", "=", id)
    .where("status", "in", maquina[evento].desde)
    .returningAll();
```

Una tabla por evento y no por estado de origen, porque es lo que el `WHERE` necesita y porque el
evento nombra el audit (`aceptar` → `ACCEPT_INVITATION`). `vender` sale de `available` además de
`reserved`: la aceptación de hoy no exige la reserva, y la tabla tiene que decir lo que el código
hace.

Va primero en el `enLote`, y lo que depende de que haya ganado va detrás con `changes() = 1`:
exactamente la forma de `responderInvitacion` del certifier, que es la que ya está bien. Un test
lee las migraciones y el código, y falla si un `.set({ status: … })` aparece fuera de `transicionar`
(como `sin-transacciones-interactivas.test.ts`).

Con eso se cierran tres hallazgos:

- **H4 y H5.** Rechazar es `transicionar(INVITACION, "rechazar")` y, en el mismo lote,
  `transicionar(UNIDAD, "liberar")` **solo si** ganó, no hay `Contract` y no queda otra invitación
  `pending` de esa unidad.
- **H6.** Invitar es `transicionar(UNIDAD, "reservar")` primero y el insert de la invitación con
  `changes() = 1` en el mismo lote. Más una migración aditiva: un índice único parcial
  `Invitation(unitId) WHERE status = 'pending'`, como `CertifierInvitation_pending_key`. Antes de
  aplicarla, contar en Turso si ya hay duplicados.

### P3 — El stage y su evento entran en el mismo lote (H1)

`transitionStage` pasa a un solo `enLote`:

1. El CAS sobre `Stage`.
2. `INSERT INTO OnChainEvent … SELECT coalesce(max(eventIndex), -1) + 1 … WHERE changes() = 1`:
   el índice se calcula **en la misma sentencia** que inserta, y SQLite/Turso tiene un solo
   escritor, así que deja de haber ventana.
3. El audit, con `auditSiGano`.

El anclaje va después, sobre un evento que ya existe. `eventoPendiente` y `anclarEvidenciaUnaVez`
calculan el índice igual. Si se cae el proceso, el peor estado posible pasa a ser "evento Declarado
sin anclar", que P4 sabe resolver, en vez de "stage avanzado sin evento", que nada resuelve.

### P4 — El hilo como máquina explícita: `sincronizarHilo(stageId)` (H2, H3, H8)

Lo que falta es nombrar la relación entre el registro y la cadena. El invariante propuesto:

> **La base está como mucho un evento adelante del hilo, y ese evento existe.**

- `sincronizarHilo` lee la cabeza viva (`findLiveThread`). Busca el primer `STAGE_TRANSITION` sin
  `outputRef` cuyo `fromState` sea el estado de la cabeza: si la cabeza ya es su `toState`, adopta
  el TXID (lo que hoy hace `repararHilosSospechosos`, pero emparejado por `eventIndex` y no por
  estado, que cierra H3); si no, lo ancla. Es `retryStageMint` generalizado, y reemplaza a
  `repair-thread.ts` en el caso común.
- `transitionStage` rechaza con 409 `STAGE_THREAD_BEHIND` si el último evento de transición del
  stage no tiene `outputRef`, y la pantalla ofrece reintentar. Así un `Failed` deja de arrastrar a
  los que siguen.
- **H8.** El `PATCH` de identidad pasa la guarda al `WHERE`: `NOT EXISTS` un evento del stage que
  no sea `Failed`. Con un mint en vuelo o huérfano, la identidad ya no se puede tocar.

Lo dispara la lectura (D-077), el `retry-anchor` que ya existe (extendido) o
`POST /evidence/reconcile`. Toca `packages/cardano` solo para leer. Nivel 🟡.

### P5 — Reintento para los anclajes por commitment (H10, H11)

`OnChainEvent.commitment` ya guarda lo que se ancló, así que reanclar un `Failed` o un Declarado
vencido no necesita recalcular nada. Hace falta un `reanclar(eventId)` con reclamo
(`WHERE status IN ('Failed') OR (status='Pending' AND txid IS NULL AND createdAt < vencimiento)`).
Firmar y liberar de nuevo lo llaman en vez de devolver la previa tal cual.

Esto es lo que SPEC-605 llama outbox. **Mainnet ya corre, y ese era su disparador 2**: es decisión
del dueño si este reintento se queda en la request o se abre SPEC-605.

### P6 — El notary firma el hash que vio (H9)

La firma recibe `{ masterHash }`, y el reclamo suma `AND <hash recalculado> = <el recibido>`. Si no
coincide, 409 `DOSSIER_CHANGED` y la pantalla recarga. Cambia el contrato de la API (el body del
`POST`, no el path de M2-D5): decide el dueño. El rechazo, igual.

### P7 — La evidencia vuelve a mirar el stage al insertar (H7)

`INSERT INTO Evidence … SELECT … WHERE EXISTS (Stage state <> 'Completed')`. Si no entró nada, 409
`STAGE_ALREADY_COMPLETED` y se borran los archivos ya subidos (`SPEC-218`: nada huérfano). El
chequeo previo se queda: es el que evita recibir el cuerpo.

### P8 — Los dominios, en la base (H12) · opcional

SQLite no agrega un `CHECK` sin reconstruir la tabla, y con Turso vivo eso es una migración nueva
con backup (D-063, `stack.md` §8b). Si se hace, se hace una sola vez para todas:

- `CHECK (status IN (…))` en cada tabla;
- `OnChainEvent`: `CHECK (status <> 'Confirmed' OR (txid IS NOT NULL AND blockTimestamp IS NOT NULL))`
  y `CHECK (status <> 'Failed' OR txid IS NULL)`;
- `Dispute`: `CHECK ((status = 'Resolved') = (outcome IS NOT NULL))`;
- `Stage`: `CHECK ((state = 'Completed') = (certifiedAt IS NOT NULL))`.

Si no se hace, P2 ya concentra los escritores; esto suma la segunda capa.

### P9 — Estados muertos

Decidir con M2-D3 a la vista si `Unit.delivered` y los estados de `Project` tienen una transición
que construir o son contrato sin pantalla. Sacarlos del enum es un cambio de contrato. Decide el
dueño.

### P10 — Los tests de concurrencia, deterministas

Un `test/helpers/compuerta.ts` que frena la primera escritura a una tabla hasta que el test la suelta
(lo que se usó para reproducir H1, H4 y H6). Cada hallazgo que se cierre lleva su test con
compuerta, no con `Promise.all`.

## 4. Orden sugerido

| Orden | Qué | Cierra | Costo |
|---|---|---|---|
| 1 | P2 en invitación y unidad + índice parcial | H4, H5, H6 | chico · una migración aditiva |
| 2 | P3 | H1 | chico · sin migración |
| 3 | P7 | H7 | chico |
| 4 | P4 | H2, H3, H8 | medio · 🟡 lee `packages/cardano` |
| 5 | P6 | H9 | chico, pero cambia el contrato: decide el dueño |
| 6 | P5 | H10, H11 | medio · se cruza con SPEC-605 |
| 7 | P1 + el resto de P2 | la deriva | medio · mecánico |
| 8 | P8, P9 | H12, los estados muertos | migración con reconstrucción · decide el dueño |

P10 va con cada uno.
