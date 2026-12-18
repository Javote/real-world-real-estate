# SPEC-901 — Firmantes, pesos y plazos en el validador, y evidencia firmada

> Corrige las tres observaciones del revisor de M4 (2026-12-04) sobre criterios del SOM de M3 que
> habíamos releído en vez de construir. La decisión es D-112; esta spec dice cómo, en cinco
> rebanadas.

## Propósito

El revisor rechazó tres lecturas de `specs/evidencia-m3/reading-of-the-som.md`:

1. *"The milestone asks for configurable signers and percentages for the construction stages. The
   contract uses one operator key, the roles are fixed, and there are no percentages."*
2. *"The milestone lists timeouts and fallback branches in the smart contracts. Your document says
   the validator has neither."*
3. *"The milestone asks the API to reject unsigned evidence. It rejects evidence that names no
   issuing authority, but it does not check a signature."*

Las tres se construyen. Las lecturas de D-089, D-092 y D-090/D-091 (el avance) dejan de valer.

## Alcance / NO-alcance

- **Cubre:** un validador v2 con política de firmantes, peso y plazo por stage; `packages/cardano`
  con v1 y v2 a la vez; la política en el modelo de datos y en el alta del proyecto; el avance
  ponderado; la verificación de una firma sobre cada evidencia en la API; Preprod y después mainnet.
- **NO cubre:** CIP-30 ni wallets de usuario (el dueño eligió *"contrato listo, piloto con admin"*):
  en el piloto, los tres conjuntos de firmantes de cada stage son `[admin]` con umbral 1. Tampoco
  re-anclar el piloto: sus hilos siguen en v1.

## Interfaz — el datum v2 (`contracts/lib/propnexus/fsm.ak`)

```
SignerSet   { keys: List<VerificationKeyHash>, threshold: Int }
StagePolicy { start: SignerSet, review: SignerSet, fallback: SignerSet,
              deadline: Int,      -- POSIX ms; 0 = sin plazo
              weight_bps: Int }   -- 1..10000; 10000 = 100 %
StageDatum  { …los siete campos de v1…, policy: StagePolicy }
```

| Transición | Firman | Después del `deadline` |
|---|---|---|
| `→ InProgress` (arrancar, retomar) | `admin` + `threshold` de `start` | o bien `threshold` de `fallback` |
| `→ Observed`, `→ Completed` (revisar) | `admin` + `threshold` de `review` | o bien `threshold` de `fallback` |

**El plazo se prueba con la ventana de validez:** venció si `deadline > 0` y la cota inferior de
`validity_range` es finita y mayor que `deadline`. El ledger rechaza la tx antes de esa cota, así
que el operador no puede usar la rama de respaldo antes de tiempo. **El `admin` sigue firmando
todo**: lo que se agrega son firmas, no se reemplaza la del operador.

## Invariantes

1. La `policy` se fija al acuñar y no cambia nunca (`identity_preserved`).
2. Un `SignerSet` válido tiene al menos una clave, claves de 28 bytes **sin repetir** (una clave
   repetida inflaría el umbral) y `1 ≤ threshold ≤ len(keys)`.
3. `1 ≤ weight_bps ≤ 10000` y `deadline ≥ 0`, en el nacimiento del hilo.
4. **Que los pesos de un proyecto sumen 10000 no lo puede ver el validador** (cada hilo es un UTxO
   aparte): lo exige el schema Zod del alta en `packages/shared`, y se dice así en la evidencia.
5. La FSM de D-020 no cambia: el plazo habilita otro conjunto de firmantes, no otro estado.
6. Un hilo v1 se avanza con el script v1 y un hilo v2 con el v2. `Stage.threadVersion` dice cuál.
7. El avance del proyecto es `Σ weight_bps de las Completed / 10000`.
8. Una evidencia sin firma, o con una firma que no verifica contra la clave registrada de quien la
   sube, se rechaza con 400 `EVIDENCE_UNSIGNED`, sin fila ni archivo huérfano (regla 10).

## Rebanadas

| ID | Qué | 🟡/🔴 |
|---|---|---|
| F1 | `fsm.ak` + `stage.ak` v2, con sus tests y los dos scripts de rechazos en verde. `contracts/plutus-v1.json` congela el blueprint de hoy, y `packages/cardano` lo sigue usando: ningún servicio cambia de comportamiento | 🟡 |
| F2 | `packages/cardano`: codec del datum v2, `stageScriptRefs` por versión, el armado de la tx con los firmantes de la política y la cota inferior cuando se usa el respaldo, y `test:yaci` | 🟡 |
| F3 | Migración `0020` (`Stage.weightBps` y la tabla `StagePolicy`), la política en el alta del proyecto (default: pesos del catálogo, el operador en los tres conjuntos), el avance ponderado | 🟡 |
| F4 | La evidencia firmada: la clave registrada, la verificación y `EVIDENCE_UNSIGNED` | 🔴 |
| F5 | Preprod y después mainnet (backup antes, `specs/stack.md` §8b); reescribir `reading-of-the-som.md` §2–5, el whitepaper v1.1 y los PDF de M4 | 🟡 |

## F1 — hecha 2026-12-04

`fsm.ak` (79 tests, antes 48) y `stage.ak` (67, antes 54), los 146 en verde. `rechazos-mutantes.mjs`:
**74 mutantes, 74 muertos**, ninguno inválido; `rechazos-trazas.mjs`: **18 `expect`, 18 con test**. v2 compila a 3122 bytes (v1: 2289), hash `5380a681…`. `plutus-v1.json` es el
`plutus.json` de `ffe80ce`, hash `0a2571c1…`; `blueprint.test.ts` lo fija. **Aceptada por el
dueño, 2026-12-09, condicionada a los tests** (*"si los tests pasan, mergea"*): ese día, sobre
`12f9587`, los 146 tests, 74 de 74 mutantes y 18 de 18 `expect` en verde, y `plutus.json` sin cambios
al recompilar.

## F2 — hecha 2026-12-04

`shared` tiene la política (`stagePolicySchema`, `firmasSuficientes`, `plazoVencido`,
`politicaDeUnaClave`) y el datum la lleva opcional: sin ella es v1. `cardano` habla las dos
versiones (ver su `CLAUDE.md`), y el puerto expone `operatorKeyHash`. Probado contra el validador
v2 real en el `Emulator`: la FSM entera, la convivencia con v1, la política reescrita, el respaldo
después del plazo y los dos rechazos previos. Coverage 100 en `cardano` y `shared`. **Aceptada por
el dueño con F1, 2026-12-09**: 194 tests con coverage 100 y `test:yaci` 6 de 6 contra el devnet. Los
casos de `yaci.test.ts` acuñan hilos v1; un hilo v2 contra un nodo real es la corrida de Preprod
(§F5).

**Costo:** un hilo v2 bloquea **2,10759 ADA** (v1: 2), unos 21,1 ADA por proyecto de 10 etapas.

## F3 y F4 — decididas 2026-12-04

- **F3: pesos, plazos y firmantes se configuran por la API (y por el MCP), sin formulario en la
  web.** Ninguna captura lo muestra. Sin configuración, cada stage nace con el peso del catálogo y
  `[operador]` en los tres conjuntos.
- **F4: la evidencia la firma quien la sube, con una passkey** (dueño: opaca, segura y
  recuperable). La aserción WebAuthn lleva como `challenge` el hash del lote (ver F4 abajo). La API la verifica con
  `@simplewebauthn/server@13.3.3`, sin el plugin de Better Auth (pide cookie firmada y sesión
  fresca con su handler apagado), y guarda `authenticatorData`, `clientDataJSON`, `signature` y la
  clave COSE para re-verificarla sin nosotros. `userVerification: "required"`; el contador no
  defiende de nada (las passkeys sincronizadas dan 0): lo que ata la firma al lote es el challenge.
  Varias passkeys por usuario, y re-registro tras recuperar la cuenta.
  - **El rpID es el dominio de la web** (`onrender.com` está en la Public Suffix List): **si la web
    cambia de dominio, todas las passkeys quedan inválidas.** El de mainnet queda
    `propnexus-web-mainnet.onrender.com` y no cambia (dueño, 2026-12-04).
  - **Un agente no sube evidencia**: `POST …/stages/:stageId/evidence` pasa a `nunca`, porque la
    firma es de una persona.

## F3 — hecha 2026-12-04

- **`0020`**: `Stage.weightBps` (default 1000; lo existente se reparte 10000 en partes iguales por
  proyecto, el resto a la última etapa) y la tabla `StagePolicy` (`signers` en JSON, `deadline` en ms,
  0 = sin plazo). **Una etapa con fila en `StagePolicy` tiene hilo v2; sin fila, v1**: no hay
  `threadVersion` aparte, y ninguna etapa de antes tiene fila.
- **`HILOS_V2`** (env, default `false`) decide si un proyecto nuevo nace v2: `true` en Preprod; en
  mainnet lo fue desde F5 (2026-12-09) y está apagado hasta `G5` desde el 2026-12-18 (D-113).
- **El alta acepta `stages`**: diez entradas con `weightBps` (suman 10000) y, opcionales, `start`,
  `review`, `fallback` y `deadline` (ISO). Lo que no se configura es el operador, resuelto al armar el
  datum (`politicaDeLaEtapa`), así que la fila no guarda la clave del operador. 400
  `STAGE_POLICY_INVALID` si se configuran firmantes o plazo sin `HILOS_V2`, sin anclaje, o si el
  operador no podría mover el hilo solo (`elOperadorPuedeFirmar`: sin eso nacería trabado).
- **El avance es `avanceDeEtapas`** (`shared/src/avance.ts`), en la API (listados, KPIs) y en la web;
  `/developer/progress` y el detalle de la unidad devuelven `weightBps` por etapa.
- El MCP recibe `stages` solo: la tool del alta sale del contrato.

## F4 — hecha 2026-12-04

- **El challenge** es `SHA-256("propnexus/evidencia/v1\n<stageId>\n<sha256 archivo 1>\n…")` en
  base64url (`mensajeDelLote`, `shared/src/firma-de-evidencia.ts`, sin dependencias: lo arman la web
  y la API). No es el root del acta: ese lo calcula el servidor después de recibir, y la persona
  tiene que firmar antes de mandar. Atarlo a la etapa impide usar la misma firma en otra. Cubre
  **todo lo que se mandó**, también lo que después se rechace por tipo o duplicado.
- **`0021`**: `Passkey` (varias por usuario; revocar pone `revokedAt` y la clave pública queda),
  `PasskeyChallenge` (los del registro, 5 min; varios vivos por usuario, porque dos dispositivos
  pueden registrar a la vez, y el registro consume el que firmó el navegador), `EvidenceSignature` (la aserción
  entera) y `Evidence.signatureId`. La firma entra en el mismo `enLote` que la evidencia, con la
  misma condición de stage abierto. La evidencia de antes queda sin firma.
- **Rutas** (HttpApi, grupo `passkeys`, todas `nunca` para agentes): `GET /passkeys`,
  `POST /passkeys/registration-options`, `POST /passkeys` (400 `PASSKEY_REGISTRATION_FAILED`),
  `DELETE /passkeys/:id`. La subida pide el campo `signature`; sin él o si no verifica, 400
  `EVIDENCE_UNSIGNED` antes de guardar nada. Pasa a `nunca` para agentes.
- **rpID** = el host del primer `WEB_ORIGIN`; los orígenes aceptados, todos los de `WEB_ORIGIN`.
- **Recuperar**: quien pierde el dispositivo entra con su contraseña y registra otra passkey; la
  pantalla de subida lo ofrece cuando la firma no sale. Una passkey sincronizada (iCloud, Google)
  ni siquiera se pierde. La firma vale lo que vale la cuenta más la verificación del dispositivo.
- **El contador** se guarda pero no defiende: las sincronizadas reportan 0.
- **Re-verificar sin nosotros**: con `EvidenceSignature`, la clave pública de su `Passkey` y los
  hashes de los archivos, cualquiera rehace el challenge y corre la verificación WebAuthn
  (`evidencia-firmada.test.ts` lo hace con `@simplewebauthn/server` puro).
- **e2e**: autenticador virtual por CDP (`conAutenticadorVirtual`, `anclarFirmando`).

## F5, Preprod — corrida 2026-12-09

En local contra Preprod, como P5 de `SPEC-701` (base nueva sembrada, `ANCHOR_MODE=real`,
`CARDANO_PROVIDER=koios`, `HILOS_V2=true`), por la API en proceso: el alta, la subida firmada con
un autenticador de software (`test/helpers/passkey.ts`) y las transiciones por sus rutas. El script
y la base quedaron en `apps/api/.data/f5/` (ignorado: solo en la máquina donde se corrió).

| Qué | Resultado |
|---|---|
| Alta con pesos `500, 2500, 1000×6, 500, 500` y la etapa 1 con `start` = una clave de 28 bytes que nadie tiene, `fallback` = el operador y plazo a 12 min | 201; los 10 hilos v2 `Confirmed` (etapa 1: `3fae6c5b…b27c`) |
| Etapa 2 (política del piloto): evidencia firmada con passkey, `InProgress`, `Completed` | `bd395646…a4f0` (evidencia), `df0d87c2…ded6`, `5ecb3344…8725`, todas `Confirmed` |
| Etapa 1 → `InProgress` **antes** del plazo | la API responde 200 y el anclaje queda `Failed` con `POLICY_DEADLINE_NOT_REACHED`: ninguna tx sale |
| La misma, **después** del plazo (la reconciliación la repara) | **`c8e43376…2b1e` `Confirmed`**: firmó solo el operador, por el respaldo |
| En la cadena (Koios `tx_info`, no nuestra base) | `invalid_before` = slot 141104408, 91 s después del plazo; el datum lleva `start = [2c685eda…]`, `review` y `fallback` = el operador, `deadline = 1796787517164`, `weight_bps = 500`; el script `2033dcb1…` validó el gasto |

**Lo que mostró:**

- **Sobre Koios ninguna transición salía** (`7070b2b`): el `utxosByOutRef` de Lucid no decodifica el
  `tx_info` de una tx del validador. Mainnet no llegó a sufrirlo (la reconciliación diaria no vio
  ningún hilo sospechoso), y Preprod y mainnet corren el arreglo desde el 2026-12-09.
- **El respaldo se abre al plazo más el margen del tip** (`TIP_LAG_MARGIN_MS`, 2 min): la cota
  inferior de la tx es `ahora − 2 min`, y es ella la que tiene que pasar el plazo.
- **Antes del plazo, el registro se adelantaba a la cadena**: la transición entraba (200) y su
  anclaje quedaba `Failed` hasta que el respaldo podía firmar. **Dueño, 2026-12-09: 409 antes de
  escribir.** `transitionStage` le pregunta al puerto `firmaElOperador(política, hacia)` —la misma
  cota inferior que pondría la tx, `ahora − TIP_LAG_MARGIN_MS`— y si no, responde 409
  `STAGE_POLICY_DEADLINE_NOT_REACHED` sin escribir nada. Sin operador (anclaje inhabilitado) no
  pregunta. La subida de evidencia a una etapa `Pending` no la arranca hasta el plazo.

## F5, mainnet — 2026-12-09

Backup verificado antes (`~/Backups/propnexus/2026-12-09_f5`: `propnexus-mainnet` y
`propnexus-west`, `.db` + `.sql`, integridad y conteos contra el `.sql` restaurado). `HILOS_V2=true`
en `render.mainnet.yaml`: los proyectos nuevos nacen v2. Los del piloto quedan en v1 y no se tocan.
**Sin proyecto v2 de prueba en mainnet** (dueño): la evidencia de M4 cita los TXID de Preprod.
`0da4479` live en las cuatro piezas. La dirección v2 de mainnet, derivada del blueprint con el admin
de mainnet: `addr1w8hgepzmmfnart77l2v8fatvtjex2q7zt6e02xspg4ds0qs68eqvd` (policy `ee8c845b…0782`);
la v1 derivada igual coincide con la publicada.

**La evidencia de M4** (`specs/evidencia-m4-fuentes/`): el whitepaper v1.1 (parte A de
`documentation-package.md`) cuenta firmantes, plazos, pesos y la evidencia firmada, y la API pasa a
105 operaciones; `mainnet-deployment.md` suma las direcciones v2 y la política. Los dos llevan un
aviso de revisión y en la portada *"revised December 9, 2026"*; el informe del piloto y las dos
firmas no cambian (lo que se registró el 2026-10-31 sigue en v1).

## Casos borde (definen los tests)

- Política con umbral 0, con umbral mayor que la cantidad de claves, con una clave repetida o con una
  clave de 27 bytes: el mint falla.
- `weight_bps` en 0 o en 10001, o `deadline` negativo: el mint falla.
- Una transición que cambia cualquier campo de `policy`: el spend falla.
- `start` = {A, B} con umbral 2 y solo A firma: falla; con A y B: pasa. Una firma de `review` no
  sirve para arrancar, y una de `start` no sirve para revisar.
- Con el plazo vencido, `fallback` sin `start` alcanza. Con el plazo sin vencer, o con la cota
  inferior infinita, `fallback` solo no alcanza. Con `deadline = 0`, `fallback` nunca alcanza.
- Sin la firma del `admin`, nada pasa, aunque firmen todos los demás.

## Preguntas abiertas


Ninguna: el dominio de la web de mainnet quedó fijo (F4).
