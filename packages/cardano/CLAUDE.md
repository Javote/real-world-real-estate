# packages/cardano — el `AnchorPort`

> Se carga solo al tocar este subárbol. Lo transversal está en el `CLAUDE.md` de la raíz.

**Es la única puerta a Cardano** (D-014). Nada fuera de acá importa Lucid ni Blockfrost.

```
port.ts        la interfaz: openThread · advanceThread · verify · awaitConfirmation · confirmedAt ·
               horasDeBloque (varios TXID en un pedido)
ledger.ts      LedgerStore — el estado del simulador (memoria o SQLite)
simulated.ts   adaptador simulado: rechaza lo mismo que rechazaría el validador
real.ts        LucidAnchorAdapter: construye las transacciones de verdad
codec.ts       StageDatum ⇄ Data de Plutus — el contrato binario con contracts/
blueprint.ts   carga el blueprint (v1: plutus-v1.json; v2: plutus.json), aplica el admin, deriva
               dirección y policy
factory.ts     createAnchorPort(): ANCHOR_MODE, sin defaults inseguros; la red por defecto es Preprod,
               el provider Blockfrost (`CARDANO_PROVIDER=koios`, sin clave: D-111)
```

**El valor dorado.** `codec.test.ts` compara el CBOR del datum contra un hex fijo, y el mismo hex
está fijado en `contracts/lib/propnexus/fsm.ak` (`t_golden_datum_encoding`). Un campo corrido pasa
el typecheck y falla recién en la cadena; si tocás `StageDatum` de un lado, los dos tests se ponen
rojos a propósito. Los índices de constructor salen del orden de declaración en Aiken:
`Pending`=0 · `InProgress`=1 · `Observed`=2 · `Completed`=3; `False`=0 · `True`=1; `Some`=0 · `None`=1.

**v1 y v2 conviven** (D-112). Un datum sin `policy` es v1 y uno con `policy` es v2, y eso elige el
script (`refsDe`): con qué se acuña, con qué se avanza y en qué dirección se busca. `findLiveThread` y
`verify` miran las dos direcciones. Cada versión tiene su reference script (`ref:publish` publica el
que falte) y cada hilo referencia el suyo; sin el suyo publicado, el validador viaja adentro de la
tx. **La clave que firma es solo la del operador** (`operatorKeyHash`): antes de armar la tx,
`exigirFirmas` rechaza con `POLICY_SIGNERS_MISSING` si la política pide otra, y con
`POLICY_DEADLINE_NOT_REACHED` si solo alcanza el respaldo y la cota inferior no pasó el plazo con un
slot de margen. **`firmaElOperador(política, hacia)` responde lo mismo sin armar nada**, con la cota
que pondría la tx (`ahora − TIP_LAG_MARGIN_MS`): la API lo pregunta antes de escribir la transición.

**Txid no es confirmación.** Los dos adaptadores devuelven `Pending` con txid; la promoción a
`Confirmed` la hace `confirmedAt()` (D-077, D-087). El simulador solo contesta por lo que él ancló
(D-079). La red de un TXID sale de `AnchorPort.network`, no de `CARDANO_NETWORK` (D-080).

## Trampas

- **El valor del hilo no puede cambiar, y el datum crece al completar** (entra el root): un hilo se
  acuña con el mínimo del ledger para su forma final (`lovelaceDelHilo`). Con los 2 ADA fijos, el
  datum v2 no entraba: Lucid subía el ADA del output de continuación y el validador decía
  *"exited prematurely"*. v1 sigue en 2 ADA; v2 con la política del piloto, 2,10759 ADA.
- **El valor dorado es doble**: `GOLDEN` (v1) y `GOLDEN_V2`, el mismo hex que
  `t_golden_datum_encoding` de `fsm.ak`.
- **Un peer de `@harmoniclabs/*` declarado a otra versión revienta en runtime** con
  `Right-hand side of 'instanceof' is not an object`: mirá el `peerDependencies` de quien lo pide
  (D-052 apaga `auto-install-peers`). Si persiste, borrá todos los `node_modules` y reinstalá.
- **El `Emulator` no ve su propio mempool**, igual que Preprod: un `awaitBlock` agregado "para que
  pase" apaga los tests de la cola.
- **La dirección del script depende del `admin`**: rotar la wallet de servicio no se puede sin
  migrar los hilos (D-093, `SPEC-304`).
- **`fromSeed` da dirección base y `fromPrivateKey` enterprise**, con el mismo payment credential:
  el faucet tiene que fondear la enterprise, que es la que mira el servicio (D-078).
- **Se construye con `chain()`, no con `complete()`**: con `complete()` desaparece el encadenamiento
  de la cola (D-082) y nada se pone rojo hasta dos anclajes seguidos.
- **El `outputRef` de un recibo sale de `reciboDelHilo()`**, que busca la salida con el thread token;
  nunca `${txid}#0`, que hoy coincide por cómo Lucid ordena las salidas y no por nada que declaremos
  (`SPEC-407`). El `#0` del simulador sí es verdad: ahí él decide los índices.
- **Un UTxO en la dirección del script no es un hilo hasta que lleva el thread token**: cualquiera
  puede pagarle al script con el datum que quiera. Todo lo que lee la cadena filtra por el token, y
  todo datum entra por `decodeStageDatum`, que valida con `stageDatumSchema` (`SPEC-408`).
- **La vista de UTxOs pendientes se vence en `enCola()`**, antes del trabajo; adentro de `enviar()`
  llega tarde. La cola guarda una promesa que nunca rechaza (un rechazo suelto mata el proceso), y
  vale para una sola instancia.
- **El reference script vive en la wallet y la selección de monedas lo trata como plata**: Lucid
  0.6.2 solo excluye los declarados con `readFrom`, así que todo pasa por `entradasDeLaWallet()`.
  Se descubre al arrancar: publicarlo (`ref:publish`) pide reiniciar la API (D-083).
- **El `admin` se deriva de la wallet, no se configura**: configurarlo aparte desincroniza firma y
  dirección en silencio.
- **Los tests de rechazo del `Emulator` exigen `/failed script execution/`**, no un `toThrow()`
  pelado, que también pasa si falla por un UTxO o un fee nuestro.
- **yaci-devkit:** la imagen `latest` es Babbage y no corre Plutus V3 (está pineada en `0.10.6`); su
  entrypoint necesita `bash`; contra él va Kupmios, no Blockfrost (`cost_models_raw`); tarda ~5 min
  (yaci-store) y el `Java command not found` es ruido; `stop` sale con 137 y no es error.
- **La ventana de validez no puede pasar el safe zone de la era** (`PastHorizon`, 300 s en el
  devnet): por eso `VALIDITY_WINDOW_MS` son 3 minutos.
- **En `yaci.test.ts` el test del reference script va último**: publicar muta el adaptador.
- **Una clave de Blockfrost inválida no dice "clave inválida"**: Lucid lee los parámetros de
  protocolo del 403 y el arranque inhabilita el puerto con *"Cannot convert undefined to a BigInt"*.
  Probala con `curl -H "project_id: …" https://cardano-preprod.blockfrost.io/api/v0/epochs/latest/parameters`.
- **Koios reparte `submittx` entre nodos**: dos anclajes encadenados pueden dar *"All inputs are
  spent"* aunque nada esté gastado (el nodo no vio a la madre). `enviarReintentando()` reenvía la
  misma tx; sacarlo deja etapas `Failed` sueltas en cada alta (D-111).
- **Una consulta nueva a un proveedor va con `consultarHoras` o como ella** (`SPEC-804`): Effect, con plazo
  y con la señal en el `fetch`. Los plazos se prueban con `TestClock`, sin esperarlos. Lucid tiene su propio
  `effect` 3.x: lo que devuelve son promesas, y sus errores no son los del 4.
- **El `utxosByOutRef` de Koios en Lucid 0.6.2 no decodifica una tx del validador**: Koios manda el
  `asset_list` del `collateral_output` como el string `"[]"` y sale un `ParseError`. Toda transición
  fallaba sobre Koios (el alta no, porque no lo usa). La cabeza del hilo se busca por su token
  (`utxosAtWithUnit`) en la dirección del script, y nada de este paquete llama a `utxosByOutRef`. En
  Koios, Lucid trae la dirección entera y filtra acá: pesa ~1 KB por hilo (11 KB con los 10 de
  mainnet, 2026-12-14, lo mismo que tarda `asset_utxos`).

## Comandos

```bash
pnpm --filter @plataforma/cardano test        # códec, blueprint, simulador y Emulator
pnpm --filter @plataforma/cardano ref:publish # publica v1 y v2 como reference scripts (🟡), una vez por red; el que ya está no gasta
pnpm --filter @plataforma/cardano test:yaci   # el flujo completo contra el devnet; abre y cierra Docker solo
```

`test:yaci` no corre en CI ni en el `test` normal.
