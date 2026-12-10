# Runbook — incidentes de mainnet

> Lo que se hace cuando algo sale mal en los servicios `-mainnet` (`render.mainnet.yaml`, D-013):
> un rollback, una clave comprometida, la wallet sin saldo, volver a Preprod, y el control de
> detección que se corre a mano cada semana (`PLAN-2026-10-05-mainnet-y-fase-2.md` §4, D-105).
> El alta de mainnet, que se hace una vez, está en [`RUNBOOK-mainnet-cutover.md`](RUNBOOK-mainnet-cutover.md)
> §1; el deploy de todos los días y los incidentes que no son de la red (arranque, CORS, 429,
> deploy colgado) son los de [`RUNBOOK-deploy.md`](RUNBOOK-deploy.md) §2–§4, que valen igual para
> los `-mainnet`. Las coordenadas (servicios, base, wallet, script) viven en
> [`stack.md`](stack.md) §8b; acá se citan solo las públicas que un comando necesita.
>
> El plan lo proponía como sección de `RUNBOOK-deploy.md`. Va aparte porque ese runbook tiene su
> versión en inglés en la evidencia de M3 (`evidencia-m3/5-ops/runbook.md`) y describe Preprod; y
> porque `RUNBOOK-mainnet-cutover.md` §4 ya pedía un documento nuevo y corto para esto.
>
> La versión en inglés que se envió con M4 es `evidencia-m4-fuentes/2-mainnet/mainnet-deployment.md`
> §7–§8. Este archivo es el de trabajo: si cambia una regla de acá, se revisa esa.

## 0 · Lo que vale para todos los incidentes

- **Nada on-chain se deshace.** Ni un rollback de código, ni uno de la base, ni volver a Preprod
  borran una transacción de mainnet. Un registro equivocado se corrige con otro registro, nuevo y
  atribuible: para eso se ancla.
- **Lo único que se puede perder es el saldo de la wallet de servicio** (D-021: ningún validador
  custodia valor). Las 2 ADA de cada hilo no se pueden sacar ni con la clave: `spend` exige que el
  output de continuación lleve el mismo valor (`spend_rejects_value_drain`, `contracts/validators/stage.ak`).
  Sí quedan inmovilizadas para siempre si el hilo se congela (D-093). Los ~10,92 ADA del reference
  script viven en la wallet (D-083) y se pierden con ella.
- **Decide el dueño.** Las claves y las firmas son 🔴 (`CLAUDE.md` §Niveles de autonomía), el alta de
  mainnet la hace él (`RUNBOOK-mainnet-cutover.md` §1) y la tabla *"Who approves what"* que se envió
  con M4 le asigna volver a Preprod. El agente detecta, mide y propone; no dispara deploys ni mueve
  fondos.
- **Producción se toca con backup verificado antes** (`stack.md` §8b, a `~/Backups/propnexus/<fecha>/`)
  y nada se borra en la misma sesión en que se reemplaza (`CLAUDE.md`).
- **Cada incidente se anota en §6** con fecha, qué pasó, los TXID involucrados y qué se decidió.
  Sin nombres, emails ni URLs internas (regla 2).

## 1 · La detección semanal

**Por qué existe.** La clave del `admin` quedó simple (D-093, D-105) y caliente en Render. Quien la
robe puede anclar transiciones falsas, acuñar hilos y gastar el saldo, y el validador no lo distingue
de nosotros. El control es comparar cada semana lo que hay en la cadena con lo que registró la
plataforma: **una transacción que la base no conoce es un incidente hasta que se explique.**

**No es un cron ni un workflow** (`CLAUDE.md`: nada de infraestructura para un problema futuro). Se
corre a mano, una vez por semana, desde una máquina con `curl`, `jq` y la CLI de Turso logueada en
la organización. Solo lee: no necesita backup ni ningún secreto de la API.

```bash
# Las dos credenciales de pago que firma o toca la clave del admin (públicas, stack.md §8b):
W=1662fabe65320a9a7eabc7ae11efdda202f2c7a521be04a8546fc9e8   # la wallet de servicio (es el admin)
S=6207ff3c19443974ee81fbf92419f20b3f45a259ea8808fe4227e6ad   # el validador: hilos y policy
D=$(mktemp -d)

# 1. Lo que dice la cadena (Koios, sin key). credential_txs ve todas las direcciones con esa
#    credencial de pago, también las variantes con staking del script.
curl -s -X POST 'https://api.koios.rest/api/v1/credential_txs?limit=1000' \
  -H 'Content-Type: application/json' \
  -d "{\"_payment_credentials\":[\"$W\",\"$S\"]}" \
  | jq -r '.[].tx_hash' | sort -u > "$D/cadena"

# 2. Lo que dice el registro: todo TXID que la API mandó a mainnet, Confirmed o Pending.
turso db shell propnexus-mainnet \
  "SELECT txid FROM OnChainEvent WHERE network = 'Mainnet' AND txid IS NOT NULL" \
  | grep -Eo '[0-9a-f]{64}' | sort -u > "$D/registro"

wc -l "$D/cadena" "$D/registro"

# 3. En la cadena y no en el registro, clasificadas: un depósito de un tercero no usa la clave;
#    todo lo que gasta de la wallet o toca el script, sí.
for tx in $(comm -23 "$D/cadena" "$D/registro"); do
  curl -s -X POST https://api.koios.rest/api/v1/tx_info \
    -H 'Content-Type: application/json' -d "{\"_tx_hashes\":[\"$tx\"],\"_inputs\":true}" \
  | jq -r --arg w "$W" --arg s "$S" '.[0] | .tx_hash + " " +
      (if ([.inputs[].payment_addr.cred] | index($w)) != null
          or ([.inputs[].payment_addr.cred, .outputs[].payment_addr.cred] | index($s)) != null
       then "USA-LA-CLAVE" else "deposito" end)'
done

# 4. En el registro y no en la cadena: anclajes enviados que todavía no confirmaron.
comm -13 "$D/cadena" "$D/registro"

# 5. El saldo, en lovelace (la presentación en ADA la hace quien lee: / 1.000.000).
curl -s -X POST https://api.koios.rest/api/v1/address_info \
  -H 'Content-Type: application/json' \
  -d '{"_addresses":["addr1vytx9747v5eq4xn740r6uy00mk3q9uk855smup9g23hun6qhk5qxw"]}' \
  | jq -r '.[0].balance'

# 6. Las corridas del cron diario de reconciliación de la última semana.
gh run list --workflow reconcile.yml --limit 7
```

**Cómo se lee.**

| Lo que sale | Qué es | Qué se hace |
|---|---|---|
| Paso 3, `USA-LA-CLAVE`, y está en §5 | Una operación del dueño ya explicada (fondeo con cambio, reference script, retiro de excedente) | Nada |
| Paso 3, `USA-LA-CLAVE`, y **no** está en §5 | **Incidente**, salvo que el dueño la reconozca como suya | Si la reconoce: se suma a §5 esa semana. Si no: §3, ya |
| Paso 3, `deposito` | Alguien le pagó a la wallet: no usa la clave. Casi siempre, un fondeo del dueño | Que el dueño la confirme y se sume a §5 |
| Paso 4, no vacío | Anclajes `Pending` con TXID que la cadena todavía no tiene | Se va solo con la reconciliación (D-077, `reconcile.yml`). Si una semana después sigue, se mira con `POST /evidence/reconcile` (`RUNBOOK-deploy.md` §1.5) |
| Paso 5, por debajo del umbral de §4 | La wallet no alcanza para lo que viene | §4 |
| Paso 6, una corrida roja | `hilosSospechosos()` encontró un hilo atrás del registro, o faltan los secrets | Leer la corrida; la guía forense es `REPORTE-2026-09-10-prueba-de-volumen.md` |
| Paso 1 con exactamente 1000 líneas | Koios corta en 1000 filas por respuesta | Repetir el paso 1 con `&offset=1000` y juntar |

**Medido el 2026-12-03** contra mainnet, con el registro sacado de
`evidencia-m4-fuentes/2-mainnet/mainnet-txids.csv` en vez de la base: 52 transacciones en la cadena,
las 48 del piloto en el registro, y las 4 de §5 como diferencia —2 `deposito` y 2 `USA-LA-CLAVE`—.
Es el mismo número que la evidencia de M4 (§7, *The detection control*).

**Lo que este control no ve.** Una transacción que lleva la firma del admin como *required signer*
pero no gasta de la wallet ni toca el script —por ejemplo, metadata `1904` pagada con fondos de
otro— no aparece en `credential_txs`. No mueve ningún hilo ni aparece en la plataforma, que solo
muestra los TXID de su registro; pero existe, y se nombra.

## 2 · Rollback: lo que vuelve atrás y lo que no

| Qué se revierte | Cómo | Qué **no** deshace |
|---|---|---|
| El código | Render → `propnexus-api-mainnet` (o `-web-mainnet`) → Deploys → **Rollback** al último sano. Es instantáneo y no espera a CI (`RUNBOOK-deploy.md` §2–§3) | La base ni la cadena. Por eso las migraciones son aditivas (D-012): el código viejo convive con el esquema nuevo |
| La base | Point-in-time restore a una base **nueva** (§2.1). En free hay **1 día** de ventana (D-105) | Las transacciones de mainnet del intervalo |
| La red | Volver a Preprod (§2.2) | Nada de mainnet: queda en el ledger público, como corresponde |

### 2.1 · Restaurar la base de mainnet

1. **Antes de restaurar, anotar lo que se va a perder.** Todo `OnChainEvent` con TXID escrito
   después del momento elegido sigue en la cadena y la base restaurada no lo va a conocer:

   ```bash
   turso db shell propnexus-mainnet \
     "SELECT id, eventType, stageId, txid, outputRef FROM OnChainEvent
      WHERE network = 'Mainnet' AND txid IS NOT NULL AND createdAt > <epoch en ms>"
   ```

   La salida va al backup del día (`stack.md` §8b), no al repo. Los TXID, a §5, como *"anclados por
   la base reemplazada"*: si no, la detección del §1 los marca como incidente.
2. **Restaurar**, siempre a una base nueva y en el mismo grupo (`--from-db` no copia entre grupos):

   ```bash
   turso db create propnexus-mainnet-restore --group propnexus \
     --from-db propnexus-mainnet --timestamp <RFC 3339>
   turso db tokens create propnexus-mainnet-restore
   ```

3. **El dueño** carga `DATABASE_URL` y `DATABASE_AUTH_TOKEN` en `propnexus-api-mainnet` y la
   reinicia. `propnexus-mainnet` no se borra en la misma sesión (tiene delete protection, además).

**El hueco:** si en el intervalo perdido avanzó un hilo, la base restaurada tiene un `outputRef` que
ya se gastó, y la próxima transición de ese stage no va a poder anclar. `sincronizarHilo` adopta o
ancla en orden de `eventIndex`, pero **no está probado** que re-adopte eventos que la base nunca
vio. Hasta probarlo, una restauración con hilos avanzados en el intervalo es un incidente propio, y
qué se hace con esos stages lo decide el dueño.

### 2.2 · Volver a Preprod

**Quién aprueba: el dueño**, como dice la tabla *"Who approves what"* que se envió con M4
(`mainnet-deployment.md` §7).

**Cómo no se hace:** cambiando `CARDANO_NETWORK` en los servicios `-mainnet`. Su base, su bucket y
su clave son de mainnet; el próximo sync del Blueprint pisa lo que se cambie en el dashboard; y
`apps/api/test/render-config.test.ts` (*"render.mainnet.yaml no declara ningún servicio fuera de
Mainnet"*) pone a CI en rojo si se cambia en el YAML.

**Cómo se hace:** se apaga un entorno y se prende el otro, que es como quedaron el 2026-10-31.

1. Suspender `propnexus-api-mainnet` y `propnexus-web-mainnet` en el dashboard de Render. Los datos
   del piloto quedan en `propnexus-mainnet` y en su bucket: no se mudan.
2. *Resume Web Service* en `propnexus-api` (Preprod, `stack.md` §8b). Las 750 h de free son del
   workspace: no alcanzan para las dos APIs prendidas todo el mes (D-105).
3. Si se pusheó a `main` con la API de Preprod suspendida, reanudar no lo trae: `render deploys
   create <srv-id> --commit <sha> --wait`, la API antes que la web (`RUNBOOK-deploy.md` §2).
4. `reconcile.yml` vuelve a Preprod: su `API` y los dos secrets `RECONCILE_ADMIN_*`, con las
   credenciales del admin de Preprod. Es un commit que corre CI.

**Lo que decide el dueño en ese momento, y las fuentes no contestan:** qué pasa con las cuentas que
el admin de mainnet creó para el piloto (en Preprod no existen) y qué se les dice a los
participantes.

## 3 · Clave de la wallet comprometida

**Cómo se detecta:** el paso 3 del §1 da una `USA-LA-CLAVE` que el dueño no reconoce; el saldo baja
sin anclajes que lo expliquen; o una transición propia falla porque el UTxO del hilo ya se gastó
(alguien lo avanzó antes).

**Qué puede hacer quien la tenga**, leído en `stage.ak`: acuñar hilos nuevos bajo nuestra policy
(un `stage_ref` repetido deja el supply en 2, y se ve), avanzar cualquier hilo vivo por una arista
válida de la FSM con el `evidence_root` que quiera, anclar metadata desde nuestra wallet y gastar
todo su saldo, reference script incluido. **No puede** sacar el ADA de un hilo, saltear la FSM,
reabrir un `Completed` ni tocar una transacción ya confirmada: lo anclado antes sigue siendo
verificable.

**En orden:**

1. **Contener, el dueño:** sacar `SERVICE_WALLET_PRIVATE_KEY` de `propnexus-api-mainnet` y
   reiniciarla. La API arranca con el puerto `disabled` (D-075): registra y no prueba —todo se ve
   "Pendiente"—, y ningún anclaje propio se mezcla con los ajenos. Si hace falta frenar también las
   escrituras, suspender el servicio.
2. **Mover el saldo** a una dirección del dueño, con la copia offline de la clave. Es una carrera
   contra quien la tiene. **El repo no tiene un comando para esto**: el retiro de excedente del
   2026-10-31 (§5) se hizo por fuera. Gastar el UTxO del reference script lo borra (D-083).
3. **Inventariar** con el §1: cada `USA-LA-CLAVE` ajena, con su TXID, a §6. Para cada una,
   `tx_info` dice qué hilo tocó (el asset name del token es el `stage_ref`).
4. **Avisar a los participantes del piloto**, el dueño (`RUNBOOK-mainnet-cutover.md` §4: en mainnet
   hay gente real que depende del anclaje). Qué y cómo se les dice no lo fija ninguna fuente.
5. **Decidir si sigue mainnet, y con qué clave.** No hay rotación (D-093): una clave nueva
   (`wallet:new` con `CARDANO_NETWORK=Mainnet`, `ref:publish`, restart; `RUNBOOK-mainnet-cutover.md`
   §1.2 y §1.9) da otro script hash y otra policy. Los hilos de la clave vieja quedan congelados para
   siempre, con sus 2 ADA, y sus stages no pueden seguir on-chain. **Con el código de hoy no hay un
   camino para un hilo congelado:** lo esperable es que la transición quede `Failed` y la siguiente
   responda 409 `STAGE_THREAD_BEHIND` (`apps/api/CLAUDE.md`); no está probado. Esa decisión es del
   dueño, y probablemente pida una spec.

**Lo que no se hace:** reutilizar la clave comprometida "porque ya está publicada la dirección";
dejarla en Render mientras se decide; generar la nueva en una máquina de desarrollo o dejarla ahí
(`RUNBOOK-mainnet-cutover.md` §1.2); intentar "corregir" on-chain lo que anclaron: se corrige en el
registro y se anota.

### Los otros secretos de la API

No son la clave de la wallet, pero un compromiso se trata igual: el dueño rota, carga en Render y
reinicia, y se anota en §6.

| Secreto | Rotar | Lo que pasa al rotar |
|---|---|---|
| `BETTER_AUTH_SECRET` | Regenerarlo en el dashboard de Render | Se cierran todas las sesiones (D-042, D-109) |
| `DATABASE_AUTH_TOKEN` | `turso db tokens invalidate propnexus-mainnet` y `turso db tokens create propnexus-mainnet` | **Sin verificar:** si invalida los tokens de todo el grupo `propnexus`, también corta a la base de Preprod. Mirarlo antes |
| `S3_ACCESS_KEY_ID` · `S3_SECRET_ACCESS_KEY` | Token nuevo de tipo **Account** en Cloudflare y revocar el viejo | Nada, si los dos se cargan juntos |
| `BLOCKFROST_API_KEY` | Regenerarla en el proyecto `real-estate-mainnet` | Hasta cargarla, el puerto queda `disabled` (D-075) |
| Un token de agente (`pnx_…`) | `pnpm --filter @plataforma/api agente:token revocar <tokenId>`, contra la base de mainnet | Ese agente deja de entrar |
| La password del admin | Cambiarla, y el secret `RECONCILE_ADMIN_PASSWORD` del repo | Sin el secret nuevo, `reconcile.yml` queda rojo y frena los deploys |

## 4 · La wallet sin saldo

**Cómo se detecta:** el paso 5 del §1; anclajes que quedan `Failed` (la declaración se escribe
igual, SPEC-013 §Invariante 2) y sus errores en Sentry; o una corrida roja de `reconcile.yml`, si
una transición sin TXID quedó atrás de otra.

**El umbral.** El saldo útil es el de `address_info` **menos lo que inmovilizan los reference
scripts** (v1 y v2, en `stack.md` §8b), que la selección de monedas no toca (D-083). Medido en Preprod: ~0,221 ADA de fee por transacción,
2 ADA bloqueadas por cada stage que se acuña y **~33 ADA por proyecto de 10 etapas** con el tour
completo de la FSM (plan §7). Por debajo de lo que pide el próximo proyecto, se fondea. El número
exacto lo fija el dueño: la regla del plan es **fondear con poco**, por tramos, porque lo que queda
en una clave caliente es lo que se pierde si se compromete.

**En orden:**

1. **El dueño fondea** `addr1vytx9747v5eq4xn740r6uy00mk3q9uk855smup9g23hun6qhk5qxw` desde su
   wallet. En mainnet no hay faucet.
2. Confirmar el saldo con el paso 5 del §1, y anotar el TXID del fondeo en §5.
3. **Sin reiniciar:** el adaptador vuelve a leer la wallet a los 3 min como mucho
   (`PENDING_UTXO_TTL_MS`, `packages/cardano/src/real.ts`). Un restart lo hace en el acto.
4. **Reanclar lo que falló.** `gh workflow run reconcile.yml` dispara la reconciliación contra
   mainnet (o `POST /evidence/reconcile` con un token de admin, `RUNBOOK-deploy.md` §1.5): repara
   los hilos atrasados, reancla firmas, liberaciones y aceptaciones `Failed` o vencidas, y confirma
   lo que ya entró. **Cada reanclaje paga su fee.** Una corrida manual publica su check en el
   último commit de `main`: si ese commit espera su deploy y la corrida falla, Render no lo
   despliega (`CLAUDE.md` §Trampas). La evidencia y los stages tienen su reintento
   propio, de admin: `POST /api/v1/evidence/:id/anchor` y
   `POST /api/v1/projects/:id/stages/:stageId/retry-anchor`.

**Lo que no se hace:** fondear de más "para no volver a pensarlo"; gastar el UTxO del reference
script para pagar fees; marcar a mano como `Confirmed` un evento sin TXID (los triggers de `0016`
lo rechazan, y la regla 17 lo prohíbe).

## 5 · Las transacciones explicadas

Lo que el §1 encuentra en la cadena y no en el registro, y no es un incidente. **Se suma acá en la
misma semana en que aparece**, con qué es y quién la reconoció; si no, la semana siguiente vuelve a
salir como pendiente.

| TXID | Fecha | Clase (§1) | Qué es |
|---|---|---|---|
| `bfa9f4f133b2cceebda84f97b27bdbcb584b831881ae22d5cc10d3f00cd2a5dd` | 2026-10-31 | `deposito` | Fondeo inicial (2 ADA) |
| `e448ec8b61cb469c791a42d47012b713050c3db29dd68f001a2c2eb2b76a2863` | 2026-10-31 | `deposito` | Fondeo de la wallet (446,65 ADA) |
| `3edf75f533132835612c2d4b03e4268ad20afe0367ffb256a43c2384f3db1ed9` | 2026-10-31 | `USA-LA-CLAVE` | Publicación del reference script (D-083) |
| `ec5678b25ac68cc7cf03c616b33d1475198ba7b777c46f4b80d42329d917ed21` | 2026-10-31 | `USA-LA-CLAVE` | El dueño retira el excedente de la wallet (305,59 ADA) |

## 6 · Registro de incidentes

| Fecha | Qué pasó | TXID | Qué se decidió |
|---|---|---|---|
| — | Ninguno hasta el 2026-12-03 | — | — |

## Acceso a la clave

`RUNBOOK-mainnet-cutover.md` §4 pide decir quién accede a la clave y cómo se audita.

- **Dónde está:** en el entorno de `propnexus-api-mainnet` en Render, y offline en dos lugares que
  guarda el dueño (D-105). En ninguna máquina de desarrollo.
- **Quién accede:** quien tenga acceso al workspace de Render. El plan recomendaba un solo titular
  (§1, decisión 7), pero **esa decisión no quedó escrita en `DECISIONS.md`** (D-105 cubre la 2 a la
  6): es del dueño.
- **Cómo se audita:** no hay un registro de lecturas de la variable que se pueda consultar desde el
  repo. El control que existe es el §1: no ve quién la leyó, pero sí si alguien la usó.
