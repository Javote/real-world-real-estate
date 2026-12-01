# Plan — las máquinas de estado, explícitas y sin estados inválidos

> Sale de [`AUDITORIA-2026-12-01-maquinas-de-estado.md`](AUDITORIA-2026-12-01-maquinas-de-estado.md):
> los hallazgos son sus `H1`–`H12` y las propuestas sus `P1`–`P10`. **El estado de cada paso vive en
> [`README.md`](README.md) §Las máquinas de estado**, no acá. Pedido por el dueño el 2026-12-01
> ("arreglá todo"). Nivel 🟡 en general: migraciones, guardas y la sincronización del hilo.

## Las decisiones que el plan toma

La auditoría dejó cinco preguntas para el dueño. El pedido de arreglar todo las resuelve así:

| Pregunta | Decisión | Por qué |
|---|---|---|
| P5: ¿reintentar adentro de la request o abrir SPEC-605? | **Adentro**: el reintento lo disparan la acción repetida, la lectura y `POST /evidence/reconcile` (que ya corre el cron `reconcile.yml`) | No suma proceso ni secreto (criterio del dueño). SPEC-605 sigue condicional |
| P6: ¿la firma recibe el hash? | **Sí**: `{ masterHash }` obligatorio en el body de firmar y rechazar | Es la cuarta afirmación del producto (D-026). El path de M2-D5 no cambia |
| P8: ¿`CHECK` en la base? | **Sí, como triggers** `BEFORE INSERT/UPDATE … RAISE(ABORT)` | SQLite no agrega un `CHECK` sin reconstruir la tabla. Un trigger es aditivo y no reescribe ninguna fila |
| P9: ¿los estados muertos se van? | **No**: M2-D1 y M2-D3 muestran *Delivered* y *Under construction*. Se quedan, declarados como estados sin evento de entrada | El diseño gana (dueño, 2026-09-09) |
| P4: ¿qué pasa con los stages del seed, que no tienen hilo? | **El freno solo aplica a stages con `STAGE_CREATED`**. Uno sin hilo sigue como hoy: la transición se registra y su anclaje queda `Failed` | Frenarlos rompería la demo y el e2e, y no tienen cadena que proteger |

## Los pasos

Un paso es un commit, salvo donde se aclara. Cada uno lleva tests deterministas con la compuerta de
P10: el test fuerza el intercalado en vez de esperar que `Promise.all` lo produzca.

| # | Qué | Cierra | Toca |
|---|---|---|---|
| M0 | Este plan, la auditoría y la sección de estado | — | `specs/` |
| M1 | `test/helpers/compuerta.ts`. Las máquinas como datos en `packages/shared/src/maquinas.ts` (P1). `transicionar` en `platform/` (P2). Invitar reclama la unidad antes de insertar, y rechazar reclama la invitación y libera la unidad solo si ganó, sin contrato y sin otra invitación pendiente | H4, H5, H6 | `shared`, `api` |
| M2 | `transitionStage`: el CAS, el evento (con `eventIndex` calculado en el mismo `INSERT`) y el audit en un solo `enLote`. `eventoPendiente` y `anclarEvidenciaUnaVez` calculan el índice igual | H1 | `api` |
| M3 | La subida de evidencia vuelve a mirar el stage en el `INSERT`. Si no entra, 409 `STAGE_ALREADY_COMPLETED` y se borran los archivos ya guardados | H7 | `api` |
| M4 | `sincronizarHilo(stageId)`: adopta o ancla, en orden de `eventIndex`, cada evento del hilo sin `outputRef`. `transitionStage` lo intenta antes de avanzar y, si el hilo sigue atrás, responde 409 `STAGE_THREAD_BEHIND`. `retry-anchor` y `repararHilosSospechosos` pasan a usarlo. El `PATCH` de identidad pone la guarda en el `WHERE` | H2, H3, H8 | `api`, `shared`, `web` (la clave del error) |
| M5 | Firmar y rechazar reciben `{ masterHash }`; si no es el vigente, 409 `DOSSIER_CHANGED`. La pantalla del notary manda el que muestra. `DOSSIER_TRANSITIONS` se borra: la regla vive en la máquina de M1 | H9 | `shared`, `api`, `web` · `BREAKING CHANGE` |
| M6 | `reanclar(eventId)` con reclamo, para los eventos por commitment `Failed` o Declarados vencidos. Lo llaman firmar y liberar repetidos y `POST /evidence/reconcile` | H10, H11 | `api` |
| M7 | El resto de P2: `CertifierInvitation`, `Dispute`, `Dossier`, `OnChainEvent` y `Stage` escriben su estado por `transicionar` (o por la función de dominio que lo envuelve), y un test falla si aparece un `.set({ status })` o `.set({ state })` fuera de ellas | la deriva | `api` |
| M8 | Migración `0016`: el índice único parcial `Invitation(unitId) WHERE status = 'pending'`, y triggers que validan cada dominio de estado y las combinaciones de H12 | H6 (segunda capa), H12 | `api` · migración |
| M9 | Los estados sin evento de entrada (`Unit.delivered`, `Project` salvo `planning`) declarados en las máquinas de M1, con un test que lo fija | P9 | `shared` |

## Lo que frena a M8

**Producción se toca con backup verificado antes** (`stack.md` §8b), y las migraciones corren en el
`startCommand` de **los dos** servicios, Preprod y mainnet, apenas CI da verde. Antes del push de M8:

1. `turso auth login` (interactivo, lo hace el dueño).
2. Backup de `propnexus-west` y `propnexus-mainnet` en `~/Backups/propnexus/<fecha>/`.
3. En las dos bases: cero filas que violen el índice o un trigger. Un trigger solo mira las
   escrituras nuevas, pero una fila vieja inválida haría fallar su próximo `UPDATE`.

Si hay filas inválidas, se corrigen con un `UPDATE` revisado antes de la migración, y la corrección
queda en el cuerpo del commit.

## Invariantes al terminar

1. Ningún `status`/`state` cambia sin pasar por la tabla de su máquina, en el `WHERE` de la misma
   sentencia que lo escribe.
2. Lo que depende de una transición (contrato, membresía, audit, evento) entra en el mismo lote, o
   no entra.
3. Un stage con hilo está como mucho un evento adelante de la cadena, y ese evento existe.
4. Todo anclaje `Failed` tiene un camino de vuelta que no es un script a mano.
5. El notary firma el hash que vio.
6. La base rechaza un estado fuera de su dominio aunque el código se equivoque.
