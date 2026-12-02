# SPEC-616 — A4 + W4: el resto, un módulo de la API con las pantallas de su rol

> Fase 2, pasos A4 y W4 ([`SPEC-611`](SPEC-611-la-migracion-fase-2.md)); el estado, en
> [`specs/README.md`](README.md). Nivel 🟡 en `evidence`, `stage` y `project` (tocan la cadena); 🟢
> en el resto. **Arranca cuando el piloto ([`SPEC-615`](SPEC-615-el-piloto-dossier.md)) está
> aprobado** (lo aprobó el dueño el 2026-12-01), y cada módulo repite su forma y su definición de
> terminado.
>
> **Suspendida el 2026-12-02 (D-108):** los módulos que faltan pasan directo a HttpApi (R3 de
> [`PLAN-2026-12-01-stack-nuevo`](PLAN-2026-12-01-stack-nuevo.md)).

## Lo que enseñó el piloto

- **No achica: ordena.** El piloto sumó 79 líneas (SPEC-615 §La regla de salida). Se sigue por lo que
  vale al cerrar A5 —una sola forma de autorizar, de fallar y de llamar a la API— y no por el conteo:
  un módulo no se frena por quedar más largo, sino por romper el arnés o la `MATRIZ`.
- **Los módulos nuevos nacen con la forma nueva.** `disputas`, `encuestas` y `metricas` (M4,
  `502`–`504`) no se migran: son el molde, junto con `dossier`.
- **El guard en `meta` es lo que habilita lo que viene**: la clase por procedimiento de
  [`SPEC-701`](SPEC-701-el-mcp-de-la-app.md) R2 se monta sobre él.

## Las dos tandas (2026-12-01)

[`PLAN-2026-12-01`](PLAN-2026-12-01-maquinas-de-estado.md) (las máquinas de estado) reescribe, en la
forma vieja y antes que A4, los handlers de tres módulos de esta spec: M1 la invitación y la unidad
(3), M3 la evidencia (4), M2 y M4 el stage y su hilo (5), y M6 los anclajes por commitment de las
liberaciones (3). Migrar esos módulos antes es pisar ese trabajo o mudar código que cambia en días.

- **Tanda 1, ya:** `notification` (1), `profile`·`user`·`auth` (2) y `audit` (7). Ninguno lo toca
  el plan de las máquinas.
- **Tanda 2, cuando M1–M5 estén en `main`:** `unit`·`invitation`·`contract`·`payment` (3),
  `evidence` (4), `stage` (5) y `project` (6), en ese orden. Son 🟡: la revisión es del dueño, línea
  por línea. El módulo 3 ya llega con `transicionar` y `MAQUINA_UNIDAD` puestos por M1.

`audit` pasa a la tanda 1 aunque sea el último del orden de abajo: lo que lo acoplaba al resto (el
TXID que lee de `OnChainEvent`, §Las cascadas) es una lectura. Las escrituras del audit no son del módulo
`audit`: cada módulo pasa la suya de `writeAuditLog` a `audit()` dentro de su lote al migrarse.

## El orden

**API, de lo más simple a lo más acoplado a la cadena:**

| # | Módulo | Viene de |
|---|---|---|
| 1 | `notification` | `notifications.routes.ts`, `domain/notify.ts` |
| 2 | `profile` · `user` · `auth` | `profile.routes.ts`, `users.routes.ts`, `auth.routes.ts` |
| 3 | `unit` · `invitation` · `contract` · `payment` | `investor.routes.ts` (6 conceptos en un archivo), `developer-comercial.routes.ts`, `contracts.routes.ts`, `capital.routes.ts`, `domain/certifier-invitation.ts` |
| 4 | `evidence` | `evidence.routes.ts`, `developer-evidencia.routes.ts`, la subida multipart (sigue en Express, D-102) |
| 5 | `stage` | `stages.routes.ts`, `certifier.routes.ts`, `domain/stage-transition.ts`, `domain/reconcile.ts` |
| 6 | `project` | `projects.routes.ts`, `projects-obra.routes.ts`, `project-cover.routes.ts`, `developer.routes.ts`, `domain/project-aggregates.ts` |
| 7 | `audit` | `audit.routes.ts` |

Un módulo por commit, o por una serie corta. Los archivos se nombran **por concepto, no por
prefijo de path** (la regla de `SPEC-015` §6 que traía
[`SPEC-608`](archive/SPEC-608-los-archivos-por-concepto.md)): un concepto no importa los
procedimientos de otro; lo compartido va a su `rules.ts` o `queries.ts`. Las lecturas repetidas que
[`SPEC-604`](archive/SPEC-604-la-capa-de-datos-sale-de-los-routers.md) quería sacar (`Stage`: 20
queries en 10 routers) quedan en el `queries.ts` de su módulo.

**Web, por rol:** `certifier` → `investor` → `developer` → `admin`. Las pantallas de un rol se
migran cuando los módulos de la API que leen ya están migrados.

## Lo que entra en cada paso, además de la forma

**El `error` de cada pantalla.** De las 27 rutas que hoy dibujan una consulta fallida como su estado
vacío (auditoría §9), las que no son del piloto: `certifier.issued`; de `developer`: `audit-log`,
`capital`, `documentation`, `index`, `investors`, `progress`, `project.$projectId.contracts`,
`project.$projectId.index`, `projects`, `units`; de `investor`: `buy`, `favorites`, `notifications`,
`unit.$unitId.contract`, `unit.$unitId.index`, `unit.$unitId.notifications`, `units`; de
`project.$projectId`: `developer`, `index`, `progress`, `stage.$stageId`. **Ninguna pantalla con
datos termina W4 sin su `errorComponent`** (dueño, 2026-10-02).

**El loader ya existe; W4 lo convierte.** Desde [`SPEC-614`](archive/SPEC-614-la-fabrica-de-queries.md)
Paso 2, cada ruta precarga con `prefetchQuery`. Al migrar la pantalla, el loader pasa a
`ensureQueryData` y el componente a `useSuspenseQuery`; si alguna ruta llegó sin loader, se escribe
directo en la forma nueva.

**Los filtros no vuelven a parpadear.** `investor.buy` y las dos de notificaciones usan
`placeholderData: keepPreviousData` (2026-10-06): al filtrar queda el resultado anterior, con
`aria-busy`, y no `<Loading />`. `useSuspenseQuery` no acepta `placeholderData`: al migrarlas, el
filtro de notificaciones (hoy `useState`) pasa a la URL con `validateSearch` + `loaderDeps`, y el
cambio de filtro va en una transición (`useTransition` o `useDeferredValue`) para que Suspense no
reemplace la lista por el `pendingComponent`. Los tests *"la lista anterior queda a la vista"* de las
tres pantallas lo fijan. **Resuelto con las dos de notificaciones (2026-12-01):** la categoría va en
`loaderDeps` y el componente lee con `useDeferredValue(filtro)`; el test, con la respuesta nueva que
no llega nunca, prueba que la lista anterior sigue con `aria-busy` y sin `pendingComponent`. Al
rechazar una invitación se saca solo `invitation` de la URL, no el filtro.

### Las cascadas

**Endpoints de pantalla, solo donde hay cascada dependiente.** Un path nuevo sale de M2-D5 o de una
decisión. Si las queries son independientes, los loaders las disparan en paralelo y no hace falta
endpoint. Medido el 2026-10-06 (`enabled:` que depende de otro dato):

| Pantalla | Qué espera a qué | Cómo se resuelve |
|---|---|---|
| `investor.unit.$unitId.index` | 7 queries en dos olas: la segunda espera el `projectId` de la unidad | El primer candidato a endpoint de pantalla. Se decide junto con el dossier del investor, que espera al proyecto solo por `estimatedDelivery` (`SPEC-615` §W3): sumarlo a `GET /investor/units/:id` resolvería esa ola sin path nuevo |
| `investor.unit.$unitId.contract` | Las liberaciones esperan el `contrato.id` | Endpoint, o el loader encadena (`ensureQueryData` del contrato, después las liberaciones) |
| `project.$projectId.stage.$stageId` | Stage → archivos del bundle → fotos | Ídem |
| `investor.unit.$unitId.dossier` | Espera el `projectId` de la unidad | Es del piloto: [`SPEC-615`](SPEC-615-el-piloto-dossier.md) |
| `project.$projectId.index` | Los documentos esperan al proyecto, sin necesitarlo | No es cascada: la resuelve `SPEC-614` Paso 2 |
| `admin.index` | Espera que se elija un proyecto | No es cascada: es interacción |

**El audit lee el TXID del `OnChainEvent`.** Con el audit escrito en la transacción, antes de que
exista el TXID (auditoría §2.3), la pantalla de audit deja de leerlo de `AuditLog.metadata.txid` y lo
busca en el `OnChainEvent` de la misma referencia. El join ya existe (`conTxidDeLaTransicion`, en
`developer.routes.ts`) y pasa a ser el único camino. Va con el módulo `audit` (7).

**Dos bugs de UX vistos grabando el video, cada uno con su pantalla:**

| Bug | Pantalla | Qué pide |
|---|---|---|
| El "Certify" de la cola del certifier navega a `/certifier/stage/:id` en vez de certificar (`AssignedStagesQueue.tsx`) | `certifier` | **Queda como el diseño** (dueño, 2026-10-22): la captura 55 y M2-D5 fila 55 dicen *Certify*, y la captura manda (regla 1) |
| El chip *Evidence by stage* del investor solo se activa con el `txid` de la transición a `Completed` (`StageChips.tsx`, `investor.routes.ts`): una etapa `InProgress` con evidencia ya anclada queda deshabilitada | `investor` | ✅ 2026-10-22: el chip mira el anclaje del paquete de evidencia, con los dos estados de M2-D4 P9 (dueño) |

**La espera al crear un proyecto** (18,5 s en Preprod, los 10 mints): ✅ 2026-10-22, un `role="status"`
abajo del botón dice por qué tarda.

### IDs con marca

Cada módulo marca sus respuestas y migra los fixtures de sus pantallas a la fábrica tipada, como el
piloto (`SPEC-615` §IDs con marca). Un módulo no está terminado con sus schemas en `string`.

## Cuándo está terminado cada módulo

La misma lista que el piloto (`SPEC-615` §Cuándo está terminado): el arnés sin cambios, el router sin
`db`, los GET sin escrituras, las pantallas sin `enabled`/`return null`/`ApiError` a mano y con su
`errorComponent`, la `MATRIZ` intacta, cero comentarios con fecha, `pnpm verify:all` y el e2e del
rol en verde. **Al cerrar cada rol, `pnpm e2e` completo.**
