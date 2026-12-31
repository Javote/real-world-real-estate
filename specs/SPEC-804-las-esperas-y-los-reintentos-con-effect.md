# SPEC-804 — Las esperas y los reintentos de la API, con Effect

> Pedido del dueño, 2026-12-28: buscar en toda la API las esperas fijas a otra API y los "intentar N
> veces", y pasar a Effect lo que convenga. Lo que falta está en [`ROADMAP.md`](../ROADMAP.md)
> §Pendiente.

## Qué se encontró

En `apps/api` y `packages/cardano` hay un solo "intentar N veces" (`enviarReintentando`) y pocas esperas.

| Dónde | Qué hace | Qué se decidió |
|---|---|---|
| `lib/anchor.ts` | El arranque del puerto no reintentaba | Hecho en `MCP-ANC` (D-075) |
| `domain/reconcile.ts` | Una lectura le preguntaba a Koios por hasta 5 TXID en serie, con 10 s de plazo cada uno: 50 s si se colgaba | **Hecho acá** |
| `cardano/src/real.ts`, el reenvío | Un `for` con 6 reenvíos cada 5 s | **Hecho acá** |
| `cardano/src/real.ts`, la hora del bloque | Dos `fetch` casi iguales, y toda falla decía "no contestó en 10000ms" | **Hecho acá** |
| `lib/geocode.ts` | 1,1 s entre pedidos y 8 s de plazo | Con su ruta, en E5: anda y tiene tests |
| `db/migrate.ts` (120 s) y `server.ts` (10 s al cerrar) | Techos del proceso, fuera de todo caso de Effect | Con R4 |
| `platform/mcp.ts` | Las tools llaman a la API por loopback, sin plazo propio | Con R4: dejan de ir por HTTP |
| `lib/storage.ts` | El SDK de S3 reintenta hasta 3 veces, salvo las subidas por stream; no fijamos plazo | Con el servicio `Storage`, en E5 |
| Los reclamos de 2, 5 y 10 min (hilo, idempotencia, anclajes) | Una fecha en la base, que sobrevive a un reinicio | **No se pasan nunca**: un `Schedule` vive en memoria |

## Qué se hizo (2026-12-28)

- **Una lectura espera a la cadena 3 s en total** (`PLAZO_POR_LECTURA`), incluida la conexión del puerto.
  Al vencer corta el pedido en curso, guarda lo que la cadena ya contestó y responde con el resto
  "Pendiente", que es lo que se puede sustanciar (regla 17). Lo que falta lo confirma la próxima lectura o
  el barrido, que no tiene este plazo. Sale en el log como `[reconcile] venció el plazo de la lectura`.
- **El reenvío es un `Effect.retry`**, con los mismos 6 intentos cada 5 s y el mismo error al rendirse.
- **La hora del bloque se pide por un solo camino** (`consultarHora`) para Koios y Blockfrost. El error
  distingue el plazo vencido de una falla de la red, y dice cuál fue.
- **`confirmedAt` acepta un `AbortSignal`**, así quien deja de esperar corta el pedido.
- **`packages/cardano` suma `effect` 4.1.7**, la versión de la API. Lucid sigue con su 3.x propio.

**De dónde salen los 3 s.** Medido contra Koios el 2026-12-28: de 0,7 a 2 s por TXID, y uno de 9,6 s. Entra
al menos uno en una lectura normal.

**Cómo se probó.** Los plazos de 3, 5 y 10 s se comprueban con el `TestClock` de Effect, sin esperarlos.
Seis cambios a propósito en el código (el plazo, los intentos, la señal, la escritura que no se corta)
ponen rojo algún test. El paquete compilado leyó de Koios la hora de una transacción real de mainnet.

## Un pedido por tanda (2026-12-31)

- **`EFF-LOTE`: la reconciliación le pregunta a Koios por todos los TXID en un pedido** (`horasDeBloque`).
  Medido el 2026-12-31 contra testnet: uno, 0,3 a 0,6 s; 50, 0,9 s. Una lectura confirma los cinco dentro de
  su plazo, y el barrido de 50 es un pedido.
- **`txidsPorPedido` dice cuántos entran:** 50 en Koios, uno en Blockfrost, que no acepta una lista. Los
  pedidos siguen en serie, y uno que falla no corta la tanda. Lo contestado se guarda aunque venza el plazo.
- **Una lectura sigue mirando 5** (`TOPE_POR_LECTURA`): subirlo es más escrituras en la base antes de
  responder, y nadie lo necesitó.

## Recién enviado y en la cola (2026-12-31)

- **`EFF-CONF`: en una red real no se pregunta por la hora recién enviada la transacción**
  (`confirmarRecienEnviado`). Medido en el backup de producción, de la creación del evento al bloque: antes
  de los 3 s entraron 8 de 263 anclajes en testnet y 4 de 48 en mainnet. Eran 0,3 a 2 s por anclaje, diez
  veces en un alta. El evento queda `Pending` con su TXID y lo confirma la lectura siguiente (D-077). Al
  simulador sí se le pregunta: contesta en el acto.
- **`EFF-COLA`: pasaba, y era peor que lo anotado.** Reproducido con el puerto frenado a mitad del envío: un
  avance de etapa, un commitment y una evidencia con el reclamo vencido salían de nuevo aunque el primero
  siguiera en la cola. Y `retry-anchor` no miraba ningún plazo: sobre un mint que esperaba su turno mandaba
  un segundo mint, y el validador no puede impedir dos hilos de la misma etapa. No se vio en producción.
- **El arreglo:** `domain/en-vuelo.ts` anota en memoria los anclajes que este proceso manda o tiene
  esperando, y ningún reclamo los toma. Un alta anota todas sus etapas desde el principio. Si el proceso
  muere, su cola muere con él y vuelve a decidir el vencimiento. Vale para una sola instancia, como la cola:
  en los segundos en que un deploy tiene dos, decide el vencimiento.
