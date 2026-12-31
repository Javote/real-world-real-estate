# SPEC-902 — La devolución de M4, completa

> **Máxima prioridad del proyecto** (dueño, 2026-12-18). `SPEC-901` puso las tres observaciones del
> revisor en el contrato y en la API; esta spec las lleva hasta la persona que firma y hasta la
> pantalla. Lo hecho está en
> [`ROADMAP.md`](../ROADMAP.md); lo que falta (**Post M4**), en el mismo archivo, §Pendiente. La decisión es D-113.

## Propósito

Que *"configurable signers/percentages"*, *"timeouts, and fallback branches"* y *"proof objects (hash +
timestamp + signer)"* sean ciertos leídos tal como están publicados, sin relectura nuestra. **La vara es
el texto de los cuatro milestones y las tres observaciones**: **D1** firmantes y porcentajes, **D2** plazos
y respaldo, **D3** evidencia con firma verificada.

## Alcance / NO-alcance

- **Cubre:** las fases G0 a G5 y tres huecos de M2 encontrados al cruzar el diseño con el código.
- **NO cubre:** un contrato nuevo (v2 alcanza), custodia o pago de valor (D-021), KYC ni guardar documentos
  de identidad, firma digital calificada.
- **Va después, en G5:** los números de M4, los videos, la documentación de entrega y v2 en mainnet.

## Decisiones

### Firmantes

| # | Decisión | Base |
|---|---|---|
| 1 | Firman personas que no son el operador. Se configura por proyecto; el ensayo de G4 y los pilotos de G5 lo usan. El operador sigue armando, firmando y enviando toda transacción | D1 (*"uses one operator key"*) · M3 |
| 2 | `start` es el developer; `review`, el certifier | D1 (*"the roles are fixed"*) · M3 (*"parameterized roles"*) |
| 3 | `fallback` es uno entre el certifier suplente y el notario. Como el operador firma siempre, el respaldo son dos personas: nunca el operador solo | D2 · M1 (escalamiento). Que sea el notario es criterio propio: ocupa el lugar del árbitro de la propuesta original |
| 4 | En la cadena se firma con la wallet del navegador (CIP-30). No se guardan claves ajenas | M1 (política de firmas) |
| 5 | El contrato es v2, sin tocar. Lo único que no sabe hacer es separar los firmantes de observar y de completar, y no hace falta: un developer en `review` podría bloquear una observación en su contra | D1 · D2 |
| 6 | Un firmante que se va se resuelve esperando el plazo. Con firmantes ajenos, el plazo y **dos** claves de respaldo son obligatorios | D2 · M1 |
| 7 | El hilo nace cuando el certifier aceptó y vinculó su wallet; hasta entonces la etapa dice "Pendiente". La política es inmutable y hoy los diez hilos se acuñan con el alta | técnica |
| 8 | Una transacción que espera a una persona usa una entrada apartada de 6 ADA y una ventana de 30 minutos. Si vence, se arma otra | técnica, medida abajo |

### Porcentajes, plazos y liberaciones

| # | Decisión | Base |
|---|---|---|
| 9 | El peso define el avance, el cronograma del contrato y el monto propuesto de cada liberación, en unidades enteras; la última etapa absorbe el redondeo | D1 (*"there are no percentages"*) · M3 |
| 10 | El developer **registra** la liberación desde la app, con la etapa completada y su firma. Ancla el hecho y no mueve plata. El monto propuesto se puede cambiar y la diferencia se ve | M4 (*"≥15 releases"*) · M2-D1 §4 |
| 11 | El plazo es una fecha por etapa, fija desde el alta. Aviso 7 días antes y al vencer, desde la reconciliación diaria que ya existe | D2 · M3 |
| 12 | La re-inspección es `Observed → InProgress`. El reembolso es el resultado de una disputa, que se abre y se resuelve desde la web | D2 · M4 (*"failed inspection → re-inspection/refund"*) |

### La firma de cada acto

| # | Decisión | Base |
|---|---|---|
| 13 | La prueba trae el hash, el momento y la firma verificable de quien subió, con los hashes del lote en orden | D3 · M3 |
| 14 | Una evidencia firmada no cambia de etapa: la firma cubre la etapa | D3 |
| 15 | Certificar, observar, liberar y firmar el dossier **pueden** llevar la passkey de quien lo hace: es opcional y sin prioridad (dueño, 2026-12-28). Sin passkey el acto sigue como hoy y nunca se muestra como firmado. Subir evidencia la sigue exigiendo | criterio propio: ningún milestone la pide. M1 §Signature and Certification Rules pide la firma del profesional o de la autoridad **en el documento**, fuera de la plataforma |
| 16 | Un contrato firmado es un PDF que el developer y el comprador firmaron fuera de la plataforma, con su hash, confirmado por el comprador desde su cuenta y anclado con el monto. Lo ven su comprador, el developer y el notario: no es evidencia de una etapa, que la ve todo el proyecto | M4 (*"signed contracts"*) · M1 (firmas fuera de la plataforma) · M2-D1 |
| 17 | La pantalla dice "Firmado por {rol} el {fecha}". Nunca "firma digital" ni un efecto legal. En el dossier público va el rol, sin el nombre | M1 · D-026 |
| 18 | La identidad del comprador es una constancia del notario; el documento no se guarda | M1 (minimización de datos) |

### Números y mainnet

| # | Decisión | Base |
|---|---|---|
| 19 | Una wallet cuenta si **firmó** una transacción anclada, no si se vinculó. El comprador puede firmar con la suya la aceptación de su contrato. No se crean wallets propias: si el número no llega, se informa el real | M4 · `SPEC-501` |
| 20 | El valor se informa en USD, 1 a 1 con USDM, con fuente y fecha | M4 |
| 21 | *"Simulated escrow value"* es el valor de los contratos y de lo liberado, y se aclara que no hay custodia | M4 · D-021 |
| 22 | Antes de mainnet, el visto legal se extiende a v2 | M4 (*"legal greenlight"*) |
| 23 | v2 en mainnet es el último paso, con el segundo piloto. **Hasta G5 no se crea ningún proyecto en mainnet** | dueño |
| 24 | El developer y el notario del piloto aprueban las pantallas nuevas antes de G5 | M2 |

## Las filas

🟡 y 🔴, según `CLAUDE.md` §Niveles de autonomía. **Para tomarlas están partidas en tareas de un commit en
`ROADMAP.md` §Pendiente** (`G1-4` es `G1-4a`, `b` y `c`); acá queda qué cubre cada una.

| ID | Qué | Cubre |
|---|---|---|
| **G0-1** | La prueba devuelve la firma, la clave pública y los hashes del lote, y un script la verifica sin la API 🟡 | D3, M3 |
| **G0-2** | Una evidencia firmada no cambia de etapa: 409 | D3 |
| **G0-3** | Una etapa que espera el plazo lo informa, y la reconciliación la retoma al vencer 🟡 | D2 |
| **G0-4** | La nota del certifier llega al developer, con aviso al observar y al certificar | M2-D1 |
| **GV-1** | v2 en el devnet local (`test:yaci`) | D1, D2 |
| **GV-2** | Una firma con una wallet real en el navegador, caso mínimo. **Decide si G2 sigue así** | D1 |
| **G1-1** | La etapa muestra sus firmantes, su plazo y su peso | D1, D2 |
| **G1-2** | Sección opcional del alta: pesos y plazos (los firmantes, con G2) | D1, D2 |
| **G1-3** | Avisos de plazo por vencer y vencido | D2 |
| **G1-4** | Cronograma `peso × total` en las dos pantallas de contrato, y "Registrar liberación" | D1, M4 |
| **G1-5** | Disputas en la web: abrir, resolver y el contador "en disputa" | D2, M4 |
| **G2-1** | Vincular y revocar una wallet 🟡 | D1 |
| **G2-2** | `packages/cardano`: armar sin enviar, juntar firmas, enviar; entradas apartadas 🔴 | D1 |
| **G2-3** | El hilo nace con sus firmantes 🟡 | D1 |
| **G2-4** | Firmar desde la app y ver las firmas pendientes: certifier, developer, respaldo 🟡 | D1, D2 |
| **G2-5** | `AuditLog` de proponer, firmar, vencer y usar el respaldo; `uniqueWalletsCount` deja de ser `null` | M3, M4 |
| **G3-1** | *Opcional:* registrar y revocar passkeys desde el perfil | — |
| **G3-2** | *Opcional:* passkey al certificar, observar, liberar y firmar el dossier 🔴 | — |
| **G3-3** | El contrato: el PDF firmado por las dos partes, su hash, la confirmación del comprador y su wallet, opcional. La invitación se ancla también al enviarla (M2-D5 fila 39) 🔴 | M4, M2 |
| **G3-4** | Las firmas de la evidencia en el dossier y en su PDF. *Opcional:* el hash de la firma de un acto en su anclaje 🔴 | M4 |
| **G3-5** | *Opcional:* firmar después la evidencia anterior, marcada como posterior | — |
| **GM-1** | El notario revisa por secciones: legal, financiera y constancia de identidad | M2-D1 |
| **GM-2** | GPS y hora de las fotos, como "declarado por la foto": son editables | M2-D1 |
| **GM-3** | El comprador ve sus propios eventos | M2-D1 §4 |
| **G4** | El ensayo en testnet, con los números de M4 como vara | todo |
| **G5** | Mainnet, con el segundo piloto 🟡 | M4 |

**Dependencias:** GV-2 antes de G2 · G2-1 → G2-2 → G2-3 y G2-4 · lo opcional
(G3-1 → G3-2) no frena nada · G2-2 antes de la wallet del comprador en G3-3 · G4 al final, y G5 después.

**G4 ensaya, no cumple:** 2 proyectos, 10 contratos, 20 bundles, 15 liberaciones (≥2 por proyecto), 350
eventos y 100 hashes, más seis casos: re-inspección, disputa con reembolso, plazo vencido con respaldo,
firma faltante, verificación por un tercero y contrato firmado por las dos partes. Son datos sintéticos y
no se reportan como números de M4.

**G5 empieza abriendo mainnet**, en un solo commit: `HILOS_V2`, `FIRMAS_DE_PERSONAS`, `ALTA_DE_PROYECTOS` y
`VITE_ALTA_DE_PROYECTOS` a `"true"` en `render.mainnet.yaml`, y su test en `render-config.test.ts`.

**A G5 se entra solo si:** G4 pasó entero · la revisión de seguridad de lo nuevo no tiene P1 · el backup
está verificado · el visto legal alcanza a v2.

## Invariantes

1. **El registro no se adelanta a la cadena** (D-112): mientras falta una firma, la etapa no cambia de estado.
2. La política de un hilo no cambia después de acuñarlo.
3. Vencido el plazo, el operador solo no mueve un hilo que tiene firmantes ajenos.
4. Una transacción que espera una firma no comparte entradas con la cola de la wallet de servicio.
5. La persona devuelve solo su firma: la API envía la transacción que ella misma armó y guardó.
6. El vínculo entre una persona y su clave vive solo en la base y no sale en ninguna respuesta pública.
7. Una firma se muestra solo si verifica (regla 17), y lo que se afirma de ella cabe en D-026.
8. Todo lo de G2 nace detrás de una variable apagada en `render.mainnet.yaml` hasta G5.
9. Una pantalla nueva usa solo componentes de M2-D3, textos del diccionario y un test ID propio.

## Cómo termina cada fase

| Fase | Termina cuando |
|---|---|
| G0 | Un script sin acceso a la API verifica una evidencia de punta a punta |
| GV | El devnet corre v2 con dos claves, y una persona aprobó una firma en su wallet |
| G1 | Un proyecto con pesos y plazos propios se opera entero desde la web |
| G2 | Un certifier completa una etapa con su wallet, y el operador solo no puede |
| G3 | Un contrato firmado por las dos partes queda anclado, y el dossier muestra las firmas de su evidencia |
| G4 | El guion pasa entero |

## Cómo quedó G0 (2026-12-18)

- **G0-1:** `signature` en la prueba: etapa, hashes del pedido en orden, clave pública y aserción. La
  migración 0023 guarda los hashes, porque la firma cubre también los archivos rechazados, que no dejan
  fila. Una firma anterior se rehace con los que quedaron; si no da el mismo challenge, `signature` es nula.
  `scripts/verify-evidence.mjs` la verifica sin la API y sin compartir código con ella.
- **G0-2:** 409 `EVIDENCE_SIGNED`. Las de antes de las firmas se siguen moviendo.
- **G0-3:** la subida responde `stageStartBlocked` con el motivo. `POST /evidence/reconcile` (diario)
  arranca las `Pending` con evidencia firmada cuando ya se puede, a nombre de quien firmó.
- **G0-4:** `GET /developer/progress` trae la nota mientras la etapa siga observada y los avisos sin leer
  de cada etapa. El developer no tiene bandeja en M2-D5: su campana lleva a Avance, y verla los marca
  leídos. Al comprador se le avisa solo al certificar.

## Cómo quedó G1-1 (2026-12-22)

- Las tres lecturas de una etapa (`GET /projects/{id}/stages/{stageId}`, `GET /certifier/stages/{id}` y
  `GET /developer/progress`) traen `weightBps` y `policy`: los tres conjuntos y el plazo. Un conjunto en
  `null` es el operador; `policy` en `null`, un hilo v1. Salen las claves del datum, nunca de quién son
  (invariante 6).
- La tarjeta `ReglasDeLaEtapa` (`STAGE-RULES`) va en el detalle del comprador y del certifier; en Avance,
  cada etapa del developer lo dice en una línea. El respaldo se muestra solo si hay plazo: sin él nunca firma.
- Se muestra lo configurado, no lo anclado: que esté en la cadena lo dice el TXID de la etapa.
- **En Preprod, desde la API publicada (2026-12-22):** proyecto `Torre Contrato v2 (test)`, con los 10 hilos
  v2 `Confirmed`. La etapa 1 pide una clave que no tiene nadie (los primeros 28 bytes del SHA-256 de
  `propnexus/preprod/test-signer/1`) y tuvo 12 minutos de plazo: antes, 409 sin escribir nada; después,
  arrancó por el respaldo en `f4273289…6cbd`, con la cota inferior 10 s después del plazo. Lo ven las
  cuentas demo de developer, buyer y certifier.

## Cómo quedó G1-4a (2026-12-28)

- **El cálculo vive una vez**, en `montosPorEtapa` (`packages/shared/src/cronograma.ts`): el peso de la etapa sobre la
  suma de los pesos, en unidades mínimas enteras. La última absorbe el redondeo, así que siempre suman el total.
- `GET /developer/projects/{id}/contracts` trae `schedule`: cada etapa con su monto y, si se liberó, el registro con su
  monto real y su TXID. Por eso ahora reconcilia al leer (D-077).
- **La tarjeta sigue la captura 40** (`CronogramaDelContrato`, `CONTRACT-SCHEDULE`), con las diez etapas y no solo las
  liberadas: las que faltan dicen "Sin liberar". Si se liberó otro monto, se ven el real y el previsto (decisión 10).
- **El porcentaje es lo liberado sobre el total**, no la cuenta de etapas: con pesos distintos no son lo mismo.
- La pantalla aclara que los pagos se hacen fuera de la plataforma (D-070). El botón de liberar es `G1-4c`.

## Cómo quedó G1-4c (2026-12-28)

- **Un botón por contrato, como la captura 40** (`RegistrarLiberacion`, `DEV-RELEASE-EXECUTE-002`): el de la primera
  etapa certificada sin liberar. Sin ninguna, o con el total ya liberado, no aparece.
- El monto propuesto es el del cronograma, sin pasarse de lo que queda del contrato. Si se cambia, se ve también el
  previsto; un monto que supera lo que queda no se envía.
- Al registrar, la etapa muestra su TXID o "Pendiente" (regla 17). La API no cambió.
- Probado en el navegador contra la API local con anclaje simulado: 201, y el cronograma pasa a 1 de 10.

## Cómo quedó G1-2 (2026-12-28)

- **Una sección apagada en el alta**, "Configurar cada etapa": sin prenderla, el pedido sale sin `stages`, como antes.
- **El peso se escribe en porcentaje**, con coma o con punto y hasta dos decimales, y se manda en puntos básicos
  enteros, sin pasar por un decimal. Arranca en partes iguales. Si no suman 100 % dice cuánto suman y no se envía.
- El 100 % (`TOTAL_WEIGHT_BPS`) vive en `packages/shared/src/avance.ts`, sin dependencias: lo usan la API y la pantalla.
- **La fecha límite es un día y vence cuando ese día termina** en la hora de quien la elige; viaja en UTC. Una sola
  alcanza: sin firmantes ajenos, el respaldo es el operador (la decisión 6 pide dos claves solo con firmantes ajenos).
- **La pantalla no deja elegir un día que ya pasó**, aunque la API lo acepta: la política no se puede cambiar después, y
  un año a medio escribir (`0027`) queda antes de 1970, que el datum no admite.
- Sin hilos v2 la API responde `STAGE_POLICY_INVALID` y la pantalla pide sacar las fechas. Los pesos solos entran igual.
- Probado en el navegador, en un celular, contra la API local con anclaje simulado: 201 con los pesos y el plazo guardados,
  y el 400 con v2 apagado. Contra Preprod no se probó.

## Cómo quedó G1-4b (2026-12-28)

- **Dos tarjetas, como las capturas 23 y 24:** el cronograma (`CronogramaDelContrato`) y las liberaciones con su
  comprobante, que ya estaban y pasan a llamarse "Liberaciones por etapa".
- `GET /investor/contracts/{unitId}` trae `schedule`, armado por la misma función que el del developer
  (`domain/cronograma.ts`): los dos ven los mismos montos. Muestra anclajes, así que reconcilia al leer (D-077).

## Cómo quedó G1-3 (2026-12-28)

- `POST /evidence/reconcile` avisa el plazo por vencer (7 días o menos) y el vencido (`domain/plazos.ts`), y dice
  cuántos salieron en `avisosDePlazo`. Una etapa completada no avisa.
- **Cada aviso sale una vez por etapa y persona**, leído o no: el `INSERT` mira la notificación anterior en la misma
  sentencia, así que no hizo falta una columna ni una migración.
- **Le llega a los developers del proyecto.** El certifier no: no tiene dónde leer ni marcar leído un aviso, y su
  campana quedaría prendida para siempre. En Avance, la etapa dice "El plazo vence pronto" o "El plazo venció".
- **La corrida diaria (`reconcile.yml`) va contra mainnet**, donde v2 está apagado hasta G5: hasta entonces no hay
  plazos que avisar ahí, y en Preprod los avisos salen solo si alguien corre la reconciliación a mano.
- Un plazo de 1970 o anterior es 400 `STAGE_POLICY_INVALID`. Antes, uno negativo daba 500, y el 1/1/1970 exacto creaba
  el proyecto sin plazo, porque en el datum el 0 es "sin plazo".

## Cómo quedó G1-5 (2026-12-28)

- **G1-5c:** la captura 40 cuenta contratos en disputa, pero una disputa se abre sobre una etapa (`SPEC-502`): la
  tarjeta dice "Etapas en disputa" y cuenta etapas distintas con una abierta. Mientras no lo sabe muestra "–", no 0.
  En un celular las cuatro tarjetas van de a dos, y el monto acordado entra.
- **G1-5a:** un botón por pantalla (`AbrirDisputa`, `DISPUTE-OPEN`), con la etapa y el motivo. El formulario avisa quién
  lo lee y que lo resuelve el certifier. El comprador no puede listar disputas (`SPEC-502`): ve la confirmación al
  abrirla, no un historial.
- **G1-5b:** en la etapa del certifier, `DisputasDeLaEtapa` (`DISPUTE-LIST`) lista las abiertas y las resuelve con uno de
  los tres resultados y un detalle. Un reembolso sin pago liberado se rechaza y la pantalla lo explica.
- Probado en el navegador contra la API local, los tres roles: abrir, contar, rechazar un reembolso y resolver, con sus
  dos entradas en el audit. **Falta:** a nadie se le avisa que hay una disputa; el certifier la ve al entrar a la etapa.

## Cómo quedó GM-2 (2026-12-28)

- **Se leen del EXIF al subir** (`apps/api/src/lib/exif.ts`, sin dependencia nueva), de los primeros 256 KB de cada
  JPEG o PNG. Lo que falta o está roto queda nulo; la foto entra igual.
- **La hora se guarda como la escribió la cámara**, en texto y sin pasarla a UTC: el EXIF casi nunca dice la zona, y
  convertirla sería inventarla. Si la foto declara la zona, va con ella. El GPS va en millonésimas de grado.
- No van a logs, ni a `AuditLog`, ni al anclaje, ni al dossier. Las fotos subidas antes quedan sin dato: no se releen.
- Un teléfono puede sacar el GPS de la foto antes de subirla: que falte es lo normal.
- **Se ven en la leyenda de la galería** de la etapa (M2-D3, `ImageGalleryModal`): "Declarado por la foto: …", con la
  hora de la cámara sin convertir. Sin dato no hay leyenda. Los trae solo `GET /projects/{id}/stages/{stageId}`, que
  pide ser miembro del proyecto, y a un agente no le salen (`TRATO_DE_CAMPOS`).
- El lector dio lo mismo que Pillow sobre un JPEG y un PNG con hora, zona y GPS, y sobre una foto real con hora y zona.

## Cómo quedó GM-3

- `GET /investor/audit-log` devuelve solo lo que hizo esa persona (M2-D1 §4: *"Investor sees own events"*), y al admin
  también solo lo suyo. Lo que hacen los demás en su obra ya está en las novedades de la unidad. La consulta es la del
  developer (`domain/historial.ts`); cada ruta pone su alcance. No es una tool del MCP.
- "Mi actividad", desde el perfil del comprador. Va sin categorías ni filtro: son las del developer, y un inicio de
  sesión saldría como "etapa".
- Muestra los últimos 100 eventos, sin paginar. Los inicios de sesión cuentan.

## Cómo quedó G3-4 (2026-12-28)

- Cada artefacto del dossier trae `uploadSignature`: el rol de quien firmó la subida y la fecha, o nada. Es el mismo
  dato para el comprador, el notario y el link público, y en ninguno va el nombre.
- **La firma se verifica cada vez que se lee el dossier** (`firmasQueVerifican`, `platform/webauthn.ts`): la aserción
  contra la clave pública guardada, el lote contra su challenge, y la etapa y el hash que la evidencia tiene hoy. Si
  algo no da, no se muestra. Revocar la passkey no saca lo ya firmado.
- **No entra en el hash maestro:** los dossiers ya firmados conservan el suyo.
- El rol es el que la persona tiene hoy, porque la firma no lo guarda: solo se muestra si es uno que sube evidencia.
- El PDF lo dice bajo cada evidencia (`signed: by developer on …`), y su nota de alcance aclara qué afirma esa línea.

## Cómo quedó G3-3b (2026-12-30)

- **Un PDF por contrato**, con el tope de la evidencia (`EVIDENCE_MAX_FILE_MB`) y el tipo mirado por los primeros bytes.
  El hash es el SHA-256 del archivo tal cual. Lo suben su developer y el admin, desde `ContratoFirmado`
  (`DEV-CONTRACT-DOCUMENT-001`) en la tarjeta del contrato. No pide passkey.
- **`ContractDocument`, migración `0025`:** una fila por archivo y un solo vigente por contrato, que lo cuida un índice
  único. No guarda el nombre del archivo, que suele traer el de una persona.
- **Se reemplaza hasta que el comprador lo confirma**, y el anterior queda. Con `confirmedAt` puesto es 409, también si la
  confirmación llega mientras el nuevo sube. Subir el mismo archivo no escribe nada.
- **Quién lo lee (M2-D1 §4):** su comprador, su developer, el notario y el admin. El certificador y otro comprador, no.
  Ningún agente lo sube ni lo baja. El notario lo baja desde la revisión del dossier (GM-1).
- **Hasta que el comprador lo confirma no se ancla, y dice "Pendiente"** (regla 17). El anclaje es G3-3d.

## Cómo quedó G3-3c (2026-12-30)

- **En "Mi contrato y pagos"** (`ConfirmarContrato`, `INV-CONTRACT-CONFIRM-003`): el comprador ve el PDF o lo descarga, y
  recién ahí se habilita "Confirmar que es mi contrato", con una pregunta que avisa que no se deshace.
- **Confirma el hash de lo que abrió**, no "lo que haya": si el developer lo reemplazó en el medio, 409
  `CONTRACT_DOCUMENT_CHANGED` y tiene que mirar el nuevo. Repetirla devuelve la primera fecha y no escribe nada.
- **Solo la hace el comprador de ese contrato:** ni el admin ni un agente. Queda en `AuditLog` con el hash.
- Confirmado, el developer ve la fecha y ya no puede reemplazar el archivo. No hay forma de deshacerlo desde la app.
- A nadie se le avisa que el contrato se subió o se confirmó: se ve al entrar.

## Cómo quedó G3-3d (2026-12-30)

El diseño lo aprobó el dueño el 2026-12-30.

- **Se ancla solo, cuando el comprador confirma.** A la cadena va una huella y una referencia opaca, el id del contrato:
  ni el monto ni un nombre. Es un `OnChainEvent` de tipo `CONTRACT_DOCUMENT`.
- **Cómo se rehace la huella:** SHA-256 de `{"contractId":…,"currency":…,"sha256Hash":…,"totalMinorUnits":…}`, con las
  claves en ese orden, sin espacios y el monto en centavos (`commitmentDelContrato`).
- **El evento se declara en el mismo lote que la confirmación** (`declararSiGano`): si el proceso se corta antes de
  enviarlo, queda declarado y lo retoma el barrido de `POST /evidence/reconcile`. Si el anclaje falla, la confirmación
  vale igual y dice "Pendiente"; repetirla también lo reintenta. Dos confirmaciones a la vez anclan una sola vez.
- **Lo ven el developer y el comprador**, con su TXID. En las novedades de una unidad sale solo el de esa unidad: las
  demás novedades son de todo el proyecto, y el contrato de otro comprador lo ven solo sus partes (decisión 16).
- **Contratos firmados, en las métricas del piloto, todavía son las invitaciones aceptadas.** Pasar a contar los
  confirmados y con TXID (decisión 16) es G3-3f: en mainnet el número bajaría de 1 a 0, y el informe del piloto que
  tiene Catalyst dice 1.
- **"Firmado el" y "Fecha de firma" siguen siendo la fecha en que el comprador aceptó la invitación**, no la del PDF.

## Cómo quedó GM-1 (2026-12-31)

- **Tres secciones:** identidad del comprador, legal y financiera (`DOSSIER_SECTIONS`). `GET` y `POST
  /notary/dossiers/:id/sections`: el `GET` trae también el contrato con su PDF vigente. La constancia la deja solo el
  notario, ni el admin ni un agente.
- **`DossierSectionReview`, migración `0026`:** quién, cuándo y qué hash del dossier y del PDF tenía a la vista. No se edita
  ni se borra. La de identidad es solo eso: ningún documento se guarda (decisión 18).
- **Si el dossier o el PDF cambian, la legal y la financiera quedan `outdated`** y hay que mirarlas de nuevo. La de identidad
  sigue valiendo. Mandar un hash que ya no es el vigente es 409 `DOSSIER_CHANGED`.
- **La pantalla** (`SeccionesDelNotario`, `NOT-SECTION-*`) reparte lo que ya mostraba: etapas y evidencia en la legal, con el
  PDF del contrato; el monto y las liberaciones en la financiera. Dice "{nombre} dejó constancia de haberla revisado",
  nunca "verificada" (D-026). El admin las ve sin el botón.
- **La captura 52 lista plano de subdivisión e informe de dominio:** la evidencia no dice de qué tipo es cada archivo, así
  que no se dibujan como ítems propios. Los de la sección financiera la captura no los muestra.
- **No es condición para firmar:** la API firma un dossier con secciones sin revisar, como la captura 52, que tiene el botón
  activo al 88 %. Exigirlo lo decide el dueño.
- **El PDF del contrato no entra en el hash maestro**, y M2-D1 (§Closing flow, paso 1) sí nombra el hash del contrato.
  Sumarlo cambia el compromiso que se ancla (🔴): lo decide el dueño.

## Cómo quedó G2-1 (2026-12-31)

- **Se prueba que la wallet es suya firmando un mensaje** (`signData` de CIP-30), no una transacción: no mueve fondos. El
  mensaje lo da `POST /wallets/challenge`, dice la red, vence a los 10 minutos y sirve una vez. La firma la verifica
  `verificarWallet` (`packages/cardano`).
- **`Wallet`, migración `0027`:** la clave de pago y la dirección. **Una vigente por persona, y una clave en una sola
  cuenta**, lo cuidan dos índices únicos: dos cuentas con la misma clave inflarían un umbral M-de-N.
- **La clave del operador no se vincula** (invariante 3), y el admin no vincula ninguna. Solo entra una dirección de clave
  y de la red del servicio.
- **La clave no sale en ninguna respuesta** ni en el audit (invariante 6): la persona ve su dirección.
- **Revocar no borra la fila ni cambia los hilos que ya nombran esa clave:** un firmante que se va se resuelve con el plazo
  (decisión 6).
- **`FIRMAS_DE_PERSONAS`** lo enciende: `true` en Preprod, `false` en mainnet hasta G5 (invariante 8). Apagada, `GET /wallets`
  dice `enabled: false`, no se vincula nada y revocar sigue andando.
- **En el perfil** (`MiWallet`, `PROFILE-WALLET-001`), para los cuatro roles y no para el admin. Lista las extensiones
  instaladas (`window.cardano`), firma con la elegida y pregunta antes de desvincular. Apagada y sin wallet, no se dibuja.
- **El e2e firma de verdad** (`e2e/_wallet.ts`: una extensión de prueba con Ed25519). Con una extensión real (Lace, Eternl)
  no se probó: necesita una persona.

## Lo que ya se midió

Contra el validador v2 real en el emulador, el 2026-12-18, con los paquetes del repo. Se convierten en
tests con G2-2.

- **Firmas ajenas, 13 de 13:** developer, certifier y respaldo firman con su clave a partir del CBOR. Se
  rechazan la firma faltante, la ajena, la de otra transacción, el respaldo antes del plazo y el operador
  solo después.
- **Cola y ventana, 5 de 5:** sin entrada apartada, cualquier anclaje de la cola invalida la transacción
  que espera. Con la ventana de hoy (3 minutos), una persona que tarda 10 la pierde; con 6 ADA apartados y
  30 minutos, sale. Con 5 ADA no alcanza.
- **Respaldo y comprador, 7 de 7:** el respaldo de la decisión 3, y el comprador firma el anclaje de su
  contrato sin tocar el validador.
- **Costo:** un hilo con esta política bloquea 2,27568 ADA (22,76 por proyecto, contra 21,08 de hoy), que
  no se recuperan. Las entradas apartadas, sí.

**GV-1, contra un nodo real (2026-12-18, `test:yaci`):** un hilo v2 recorre la FSM con la política del
piloto; el developer arranca y el certifier completa firmando el CBOR que arma el servidor; sin esa firma
rechaza el nodo, y el operador solo no puede hasta que vence el plazo. Ahí entra por el respaldo.

**GV-2, con una wallet real (2026-12-30, Lace 1.32.5 en Preprod): G2 sigue así.** Lace firmó por CIP-30, con
`signTx(cbor, true)`, la apertura de un hilo v2 que paga el operador. Devolvió una sola firma, la de la
persona, y verifica contra esa transacción. La wallet no tenía fondos: no hacen falta para firmar. Lace le
muestra 0 tADA de movimiento, el costo y el vencimiento. No se envió nada. La extensión era la real, manejada
por un script con una wallet de prueba.

**Sin probar:** otra wallet que no sea Lace, una wallet real sobre una transición (GV-2 firmó la apertura), y en
el devnet una ventana de más de 300 s, que es su máximo.

## Cómo se prueba

En local primero: emulador, devnet en Docker (`test:yaci`), y la app con su base propia contra Preprod. La
wallet real ya se probó una vez (GV-2).
