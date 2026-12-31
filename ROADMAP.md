# ROADMAP

**El único lugar donde está lo que falta y lo que se entregó** (dueño, 2026-12-29). Tres partes: §Pendiente,
§Archivos comunes y §Entregado.

# Pendiente

En tareas de un commit para **dos desarrolladores en paralelo**. El detalle está en la spec de cada parte; si una
spec o un plan dice otra cosa sobre qué falta, vale esta lista.

- **Carril A**, la obra: etapas, evidencia, cadena, certifier, notario. **Carril B**, lo comercial: contratos,
  liberaciones, disputas, comprador, métricas. Dentro de una parte, A y B no comparten archivos propios; los
  comunes (diccionarios, `port.ts`, los generados) están en §Archivos comunes.
- **Tomar una:** la primera libre de tu carril con lo que espera ya hecho. Su estado pasa a `▶ <nombre>` en
  un commit de solo este archivo. **Al cerrarla, su fila pasa a §Entregado** en el mismo
  commit.
- **Una migración abierta por vez:** se avisa al tomarla y se numera al hacer el rebase.
- **`después`** es una tarea congelada hasta que Catalyst apruebe: no se toma (§2 y §3).
- 🟡 y 🔴, según `CLAUDE.md` §Niveles de autonomía. Las 🔴 las lidera el dueño.

## 1 · Para terminar

Va antes que todo lo demás (D-113, [`SPEC-902`](specs/SPEC-902-la-devolucion-de-m4-completa.md)): es lo que piden los
entregables y las observaciones recibidas. **Hasta `G5` no se crea ningún proyecto en mainnet.** Se prueba en local antes
de pushear: emulador, devnet y la app contra Preprod.

### 1.1 · Lo que el diseño pide y falta

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| G3-3a | B | La invitación se ancla también al enviarla 🔴 | `developer-comercial.routes.ts` | — | libre |
| MAPA | B | Reproducir y arreglar el mapa de ubicación, que a un revisor no le cargó bien en Preprod (2026-10-24). Sin causa todavía | `LocationMapModal.tsx` | — | libre |

`G3-3a` no se discute: el flujo de alta del diseño entregado pide el anclaje al enviar.

### 1.2 · Contratos firmados y un dossier completo

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| GM-4 | A | El hash del contrato firmado entra en el hash maestro del dossier, como en el flujo de cierre del diseño. Los ya firmados conservan el suyo 🔴 | `modules/dossier` | — | libre |
| GM-5 | A | Al subir evidencia se elige una de las seis categorías de la taxonomía entregada, y el notario ve plano e informe de dominio como ítems (captura 52). El campo `category` ya existe, pero la web manda siempre "document" o "inspection" | `developer.project.$projectId.upload.tsx`, `SeccionesDelNotario` | — | libre |
| G3-3f | B | En las métricas del piloto, contar como firmados solo los contratos confirmados y anclados | `modules/metricas` | CAB-1 | libre |

Firmar el dossier **no** exige las tres secciones revisadas: la captura 52 tiene el botón activo al 88 %.

### 1.3 · Cada persona firma con su wallet

Hoy en la app publicada firma solo el operador.

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| G2-2a | A | Armar una transacción sin enviarla 🔴 | `packages/cardano` | — | libre |
| G2-2b | A | Juntar las firmas y enviarla 🔴 | `packages/cardano` | G2-2a | libre |
| G2-2c | A | Entradas apartadas de 6 ADA y ventana de 30 minutos 🔴 | `packages/cardano` | G2-2a | libre |
| G2-4a | A | API: las firmas pendientes y recibir una 🟡 | un módulo nuevo, una migración | G2-2b | libre |
| G2-3 | A | El hilo nace cuando el certifier vinculó su wallet 🟡 | `domain/stage-transition.ts`, `modules/developer/alta.ts` | G2-2b | libre |
| G2-5a | A | Auditar proponer, firmar, vencer y usar el respaldo | `shared/src/audit.ts`, el módulo de G2-4a | G2-4a | libre |
| G2-4b | B | El certifier firma lo pendiente desde la app 🟡 | `certifier.index.tsx` | G2-4a | libre |
| G2-4c | B | El developer firma lo pendiente desde la app 🟡 | `developer.progress.tsx` | G2-4a | libre |
| G2-4d | B | El respaldo firma cuando venció el plazo 🟡 | `notary.index.tsx` | G2-4a | libre |
| G2-5b | B | Contar las wallets que firmaron (`uniqueWalletsCount`) | `modules/metricas` | G2-4a, WALLETS | libre |
| G3-3e | B | El comprador puede firmar su contrato con su wallet 🔴 | `investor.routes.ts` | G2-2b | libre |

### 1.4 · Ensayo y mainnet

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| COR-1 | A | Mirar, solo leyendo las dos bases, si un cliente que cortó dejó algo a medias antes de `4674447`: un anclaje sin su audit o una evidencia sin su archivo | las bases de Preprod y mainnet | el sí del dueño | libre |
| G4-1 | A | El guion del ensayo: 2 proyectos con el volumen comprometido | scripts | 1.1, 1.2, 1.3 | libre |
| G4-2 | B | Los seis casos del ensayo: re-inspección, disputa, plazo vencido, firma faltante, verificación ajena, contrato firmado | scripts | 1.1, 1.2, 1.3 | libre |
| G4-3 | A | Correrlo entero en testnet y anotar el resultado | — | G4-1, G4-2 | libre |
| G5-1 | B | Revisión de seguridad de lo nuevo, sin P1 | `SECURITY-REVIEW-2026-09.md` | G4-3 | libre |
| G5-2 | A | Abrir mainnet a v2, con backup 🟡 | `render.mainnet.yaml`, `render-config.test.ts` | G5-1 | libre |
| G5-3 | B | Los números, los videos y los documentos de entrega | `specs/evidencia-m4*` | PILOTO-2 | libre |

## 2 · Después de la aprobación

**Congelado hasta que Catalyst apruebe lo entregado: ningún entregable lo pide.** El estado `después` quiere decir que no se toma, aunque no espere a nada.

### 2.1 · Firmar cada acto con passkey

Subir evidencia sigue exigiendo la passkey; los demás actos siguen como hoy.

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| G3-1 | B | Perfil: ver, sumar y revocar passkeys (la API ya está) | `ProfileScreen.tsx` | — | después |
| G3-2a | A | La base: pedir, verificar y guardar la passkey de un acto 🔴 | `platform/webauthn.ts`, una migración | G3-1 | después |
| G3-2b | A | Passkey al certificar y al observar 🔴 | `modules/certifier`, `certifier.stage.$stageId.tsx` | G3-2a, G1-5b | después |
| G3-2c | A | Passkey al firmar el dossier 🔴 | `modules/dossier`, `notary.dossier.$dossierId.tsx` | G3-2a | después |
| G3-2d | B | Passkey al registrar una liberación 🔴 | `developer-comercial.routes.ts`, `developer.project.$projectId.contracts.tsx` | G3-2a | después |
| G3-4a | A | El hash de esa firma viaja en el anclaje 🔴 | `domain/anchoring.ts` | G3-2a | después |
| G3-5 | A | Firmar después la evidencia anterior, marcada como posterior 🟡 | `modules/evidence`, `developer.project.$projectId.upload.tsx` | G3-1 | después |

### 2.2 · La API en HttpApi

El patrón está en [`SPEC-803`](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md). Una fila, un módulo.

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| E5-unit | B | `unit` a HttpApi | `investor.routes.ts`, `developer-comercial.routes.ts` | 1.1, 1.2 | después |
| E5-invitation | B | `invitation` a HttpApi | los mismos | E5-unit | después |
| E5-contract | B | `contract` y `payment` a HttpApi | los mismos, `contracts.routes.ts`, `capital.routes.ts` | E5-invitation | después |
| R4-a | A | La API sobre el servidor de Effect, sin Express 🟡 | `app.ts`, `server.ts` | todo E5, R0-2 | después |
| R4-b | B | OTel y el entorno en Effect 🟡 | `instrumentation.ts`, `platform/config.ts` | R4-a | después |
| BA4 | B | La sesión en una cookie de primera parte 🔴 | `auth/session.ts`, `platform/better-auth.ts` | R0-2, R4-a | después |

### 2.3 · Stack

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| R0-2 | A | Medir el rewrite y el arranque en Render, con un script | una spec | RENDER-2 | después |
| R1 | B | pnpm 11, Node 26, TypeScript 7 y Vite+, uno por commit; TypeScript 7 primero ([`SPEC-805`](specs/SPEC-805-r0-6-vite-plus-y-typescript-7.md)) 🟡 | toolchain y CI | — | después |
| R6 | B | La web con React Aria, TanStack Form y Paraglide, uno por commit | `apps/web` | R1, 222-b | después |
| R7 | A | Pasar a Postgres, en Neon ([`SPEC-806`](specs/SPEC-806-r0-8-donde-vivir-con-postgres-gratis.md)) 🟡 | migraciones, las dos bases | el sí del dueño | después |

### 2.4 · La app instalable (SPEC-222)

Hecha en la rama `spec-222-pwa`, sin mergear ([`SPEC-222`](specs/SPEC-222-la-pwa-que-d-065-decidio.md)). El 2026-12-31
quedó al día con `main` y probada sin conexión sobre el build de producción. **`main` despliega Preprod y mainnet a la vez, y
revertir el commit no la saca de los navegadores que ya la instalaron**: la baja es `sw-baja.js`.

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| 222-b | B | SPEC-222: mergearla a `main` y publicarla en Preprod y mainnet 🟡 | `apps/web` | el sí del dueño | después |
| 222-c | B | SPEC-222: la pasada a mano en las dos webs: instalar, cortar la red y ver el aviso | — | 222-b | después |

## 3 · MCP

También **después de la aprobación**. Funciona y está encendido en Preprod
([`SPEC-701`](specs/SPEC-701-el-mcp-de-la-app.md)); falta mainnet.

| ID | Carril | Qué | Toca | Espera a | Estado |
|---|---|---|---|---|---|
| MCP-ESC | A | Probar un alta en Preprod con un token de escritura | — | el sí del dueño | después |
| MCP-BUY | B | Probar un token de comprador en Preprod | — | el sí del dueño | después |
| MCP-ACE | B | Guardar que la persona aceptó el texto antes de darle el token 🟡 | `db/agente-token.ts` | MCP-LEX | después |
| MCP-ON | A | Encenderlo en mainnet, con una decisión escrita | `render.mainnet.yaml`, `render-config.test.ts` | MCP-ACE | después |
| MCP-OAUTH | B | Entrar desde claude.ai y ChatGPT: escribir `SPEC-702` | una spec | el sí del dueño | después |
| MCP-FX | A | El `McpServer` de Effect en lugar del SDK | `platform/mcp.ts` | R4-a | después |

## 4 · Lo que solo puede hacer una persona

| ID | Quién | Qué | Destraba |
|---|---|---|---|
| VOLUMEN | dueño | Decidir el tamaño del segundo piloto antes de abrir mainnet | PILOTO-2 |
| WALLETS | dueño | Decidir qué cuenta como wallet única en las métricas: solo la que firmó una transacción anclada (`SPEC-902`, decisión 19) o también la vinculada con firma verificada | G2-5b |
| CAB-1 | dueño, developer y comprador | Subir a mainnet el contrato firmado de Cabildo 4987 y que el comprador lo confirme: así el número de contratos sigue en 1 al cambiar la regla. Es también el primer anclaje de mainnet por Koios | G3-3f |
| PILOTO-2 | dueño | El segundo piloto, después de abrir mainnet | G5-3 |
| CATALYST | Catalyst | Aprobar lo entregado | §2 y §3 · sacar PostHog |
| ACC-1 | alguien con VoiceOver | Recorrer el checklist de [`SPEC-112`](specs/SPEC-112-pasada-de-accesibilidad-con-voiceover.md) §5 | cerrar `SPEC-112` (la guía de diseño lo pide) |
| REV-API | dueño | Leer línea por línea lo 🟡 que pasó a HttpApi el 2026-12-29: E4 y E5, y `4674447` | — |
| BA2 | dueño | Borrar `JWT_SECRET` de las dos APIs en Render: ya no se usa | — |
| MCP-LEX | abogado | Después de la aprobación: revisar el [texto legal](specs/LEX-2026-12-04-texto-legal-del-mcp.md); antes, el dueño completa lo que está entre corchetes | MCP-ACE |
| SI-222 | dueño | Después de la aprobación: decidir si la app instalable (SPEC-222) se publica en Preprod y mainnet | 222-b |
| RENDER-2 | dueño | Después de la aprobación: crear dos servicios de prueba en Render | R0-2 |

## 5 · Sin fecha: se hacen si pasa algo

- **Cuando Catalyst apruebe:** sacar PostHog.
- **Con el próximo anclaje de mainnet:** confirmar que sale por Koios. Desde el cambio del 2026-12-04 no hubo ninguno.
- **Si el servicio sale del plan gratis o una pantalla se vuelve lenta por la cadena:** anclar fuera del pedido (`SPEC-605`).
- **Después de mainnet:** subir los archivos directo a R2, con URLs prefirmadas (D-011).
- **Si pesa el costo de anclar:** juntar el anclaje de la evidencia con el de la etapa (`PROPUESTA-2026-09-09`).
- **Por decidir, sin apuro:** verificar una prueba en la web sin tener cuenta · cuánto se guardan los datos · la
  palabra "certificado" en la UI · los MCP de terceros para el repo (`SPEC-020`) · versionar los deploys (D-015).

# Archivos comunes: solo se agrega, y rebase antes del push

- `packages/shared/src/http-api/index.ts` (el `.add(<Grupo>)` de `Api`) y `apps/api/src/platform/http-api.ts`
  (el `Layer.provide` del grupo). **Un módulo nuevo pone sus handlers en `modules/<módulo>/http-api.ts`**
  y en `platform/http-api.ts` suma una línea: así dos carriles no editan el mismo bloque.
- `apps/web/src/i18n/dictionary.ts` y `en-US.ts`: cada tarea agrega sus claves junto a las de su pantalla.
- `apps/web/src/api/port.ts` y `port.contract.test.ts`; `apps/api/test/http-api.test.ts` y
  `packages/shared/src/http-api/http-api.test.ts` (las listas de rutas esperadas).
- **Generados: no se mergean, se regeneran después del rebase**: `apps/api/api-docs/propnexus.openapi.json`
  (`pnpm --filter @plataforma/api docs:openapi`).

# Entregado

Una línea por tarea, desde diciembre de 2026. Lo anterior, en `specs/README.md`.

## Las observaciones recibidas

Eran tres: firmantes y porcentajes, plazos y respaldo, y evidencia sin firma. Lo construido está abajo; llevarlo hasta la
persona que firma es §Pendiente 1.

### Las tres observaciones, en el contrato y en la API

| ID | Qué | Fecha | Dónde |
|---|---|---|---|
| M4-F1 | El contrato v2: firmantes M-de-N, plazo con respaldo y peso por etapa | 2026-12-04 | `67307fc` · [SPEC-901](specs/SPEC-901-firmantes-pesos-y-plazos-en-el-validador.md) |
| M4-F2 | El adaptador habla v1 y v2: el piloto sigue verificable tal como está | 2026-12-04 | `96801f5` |
| M4-F3 | Peso, firmantes y plazo en el alta (por API y MCP) y el avance ponderado | 2026-12-04 | `affb90c` |
| M4-F4 | La evidencia se firma con passkey al subirla; sin firma se rechaza | 2026-12-04 | `6a01166` · `9ead6f2` |
| M4-F5 | Probado en Preprod y publicado; la evidencia y el whitepaper v1.1, revisados | 2026-12-09 | `0da4479` · `12f9587` · en mainnet, v2 está apagado hasta `G5` desde el 2026-12-18 (`45c3660`, D-113) |
| M4-F6 | El reference script de v2, publicado en mainnet | 2026-12-10 | `7b658d5` · `a1148b8a…21da`, en `stack.md` §8b |

### Que lo afirmado se pueda comprobar y se vea

| ID | Qué | Fecha | Dónde |
|---|---|---|---|
| G0-1 | La prueba devuelve la firma, la clave pública y los hashes del lote, y un script la verifica sin la API | 2026-12-18 | `e6d030d` · [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) |
| G0-2 | Una evidencia firmada no cambia de etapa: 409 | 2026-12-18 | `e6d030d` |
| G0-3 | Una etapa que espera el plazo lo informa, y la reconciliación la retoma al vencer | 2026-12-18 | `e6d030d` |
| G0-4 | La nota del certifier llega al developer, con aviso al observar y al certificar | 2026-12-18 | `e6d030d` |
| GV-1 | v2 en un nodo Cardano local, con firmas de otras personas | 2026-12-18 | `85aed81` |
| G1-1 | La etapa muestra sus firmantes, su plazo y su peso | 2026-12-22 | `2ce7d98` · proyecto `Torre Contrato v2 (test)` en Preprod |

## Para terminar

| ID | Qué | Fecha | Dónde |
|---|---|---|---|
| G1-4a | El contrato del developer muestra cuánto le toca a cada etapa por su peso, qué se liberó y su comprobante | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-4a |
| G1-4c | El developer registra la liberación de la próxima etapa certificada, con el monto propuesto por su peso | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-4c |
| G1-4b | El comprador ve en su contrato cuánto le toca a cada etapa y qué se liberó | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-4b |
| G1-5c | Los contratos del developer cuentan las etapas en disputa, y el monto acordado entra en un celular | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-5 |
| G1-5a | El developer y el comprador abren una disputa sobre una etapa desde la pantalla del contrato | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-5 |
| G1-5b | El certifier ve las disputas abiertas de una etapa y las resuelve | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-5 |
| G1-2a | El alta deja elegir cuánto pesa cada etapa, en una sección opcional; si no suman 100 % no se envía | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-2 |
| G1-2b | El alta deja elegir la fecha límite de cada etapa, en la misma sección opcional | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-2 |
| G1-3 | El developer recibe un aviso 7 días antes del plazo de una etapa y otro al vencer | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G1-3 |
| GM-2a | Al subir una foto se guardan la hora y el GPS que declara en su EXIF | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó GM-2 |
| GM-3 | El comprador ve desde su perfil lo que hizo en la plataforma, con el comprobante de lo anclado | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó GM-3 |
| GM-2b | La galería de la etapa muestra la hora y el GPS como "declarado por la foto" | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó GM-2 |
| G3-4b | El dossier, también el del link público, dice qué rol firmó cada evidencia y cuándo, solo si la firma verifica | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G3-4 |
| G3-4c | El PDF del dossier lleva esas mismas firmas | 2026-12-28 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G3-4 |
| UI-OK | Las pantallas nuevas entregadas hasta esta fecha, aprobadas (`SPEC-902`, decisión 24) | 2026-12-30 | lo informó el dueño |
| LEX-V2 | El visto legal alcanza al contrato v2 (`SPEC-902`, decisión 22) | 2026-12-30 | lo informó el dueño |
| GV-2 | Una wallet real (Lace) firma una transacción v2 que paga el operador, y la firma verifica | 2026-12-30 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Lo que ya se midió |
| G3-3b | El developer sube el PDF del contrato firmado por las dos partes, y queda su hash | 2026-12-30 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G3-3b |
| G3-3c | El comprador abre el PDF firmado y confirma desde su cuenta que ese es su contrato | 2026-12-30 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G3-3c |
| G3-3d | El contrato firmado se ancla con su monto cuando el comprador lo confirma | 2026-12-30 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G3-3d |
| GM-1a | API: el notario deja constancia de cada sección del dossier que revisó | 2026-12-31 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó GM-1 |
| GM-1b | El notario ve el dossier por secciones, baja el contrato firmado y deja su constancia en cada una | 2026-12-31 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó GM-1 |
| G2-1a | API: cada persona vincula y revoca su wallet, probando que es suya con una firma 🟡 | 2026-12-31 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G2-1 |
| G2-1b | Perfil: cada persona vincula y desvincula su wallet del navegador (CIP-30) | 2026-12-31 | [SPEC-902](specs/SPEC-902-la-devolucion-de-m4-completa.md) §Cómo quedó G2-1 |

## MCP

| ID | Qué | Fecha | Dónde |
|---|---|---|---|
| v1 | `/mcp` para el developer: tokens `pnx_`, una clase por ruta, idempotencia, cuota de anclajes y el canal en el audit | 2026-12-04 | `SPEC-701` · D-107 |
| P5 | La demo de punta a punta con Claude Code, en local contra Preprod: 10 de 10 anclajes `Confirmed` | 2026-12-04 | `60777a0` · D-111 |
| MCP-K | Preprod ancla por Koios en vez de Blockfrost | 2026-12-04 | backup en `~/Backups/propnexus/2026-12-04_mcp-k` |
| MCP-BF | Mainnet, también por Koios: Blockfrost cierra el 2027-01-31 | 2026-12-04 | backup en `~/Backups/propnexus/2026-12-04_mcp-bf` · falta su primer anclaje por Koios |
| MCP-P6 | El comprador entra, solo para leer: 24 tools | 2026-12-16 | `6dbb7b0` · mostró una fuga de datos entre compradores, cerrada en `d656dae` y `8c44240` |
| MCP-bugs | La tool del alta pide `totalUnits`, y emitir un token por comando queda dicho en el audit | 2026-12-16 | `6dbb7b0` |
| MCP-PRE | `/mcp` encendido en Preprod | 2026-12-16 | `6dbb7b0` |
| MCP-TOK | El primer token real de Preprod: Claude Code entró con él, de `lectura` | 2026-12-28 | `1f2dbe7` · [SPEC-701](specs/SPEC-701-el-mcp-de-la-app.md) |
| MCP-ANC | Si Koios falla al arrancar, la API reintenta en vez de quedar sin anclar | 2026-12-28 | `8f8f010` · D-075 |

## Better Auth

| ID | Qué | Fecha | Dónde |
|---|---|---|---|
| B0–B3 | Better Auth detrás de `sesionDesde`, la credencial en `Account`, sesión por header `bearer` | 2026-12-03 | D-109 · `SPEC-801` |
| BA1 | D-109 revisada y aprobada: cada obligación tiene su test | 2026-12-04 | `99917ba` |
| BA3 | `profile`, `user` y `auth` en HttpApi | 2026-12-04 | `2c56fa8` · `4cf390c` · `7ad3da6` |

## Effect y HttpApi

| ID | Qué | Fecha | Dónde |
|---|---|---|---|
| E1–E3 | Los servicios de Effect, el piloto aprobado y el HttpApi delante de Express | 2026-12-04 | `SPEC-802` · `PLAN-2026-12-01` §R2 |
| E4-dossier | `dossier` entero en HttpApi, con el PDF y el link público | 2026-12-04 | `cc78c6f` · `15405c3` · `341f59f` · [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E4-encuestas | `encuestas` en HttpApi: responder sin sesión y el NPS del admin | 2026-12-29 | [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E4-metricas | `metricas` en HttpApi: el panel del piloto y la completitud documental | 2026-12-29 | [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E4-notificaciones | `notificaciones` en HttpApi: la campana, marcar leída y el listado del comprador | 2026-12-29 | [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E4-audit | `audit` en HttpApi: el registro completo y la medición de reserva a cadena | 2026-12-29 | [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E4-disputas | `disputas` en HttpApi, con reglas que leen el cuerpo y el query; se retira el contrato de oRPC | 2026-12-29 | [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E5-evidence | `evidence` en HttpApi: verla, bajarla, corregirla, anclarla, probarla y subirla, con el multipart de Effect en lugar de Multer | 2026-12-29 | [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E5-stage | `stage` y `certifier` en HttpApi: la etapa, sus transiciones y todo lo del certifier | 2026-12-29 | [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| E5-project | `project` en HttpApi: `/projects`, `/developer` y la portada; la API deja Multer, y una escritura termina aunque el cliente corte | 2026-12-29 | [SPEC-803](specs/SPEC-803-e4-los-modulos-sin-estado-en-httpapi.md) |
| EFF-ESP | Una lectura espera a Koios 3 s en total, y el reenvío y la hora del bloque van con Effect por un solo camino | 2026-12-28 | D-077 · [SPEC-804](specs/SPEC-804-las-esperas-y-los-reintentos-con-effect.md) |
| EFF-COLA | Un anclaje que espera su turno en la cola no se manda dos veces, tarde lo que tarde | 2026-12-31 | [SPEC-804](specs/SPEC-804-las-esperas-y-los-reintentos-con-effect.md) §Recién enviado y en la cola |
| EFF-CONF | En una red real no se pregunta por el bloque recién enviada la transacción: lo confirma la lectura | 2026-12-31 | D-087 · [SPEC-804](specs/SPEC-804-las-esperas-y-los-reintentos-con-effect.md) §Recién enviado y en la cola |
| EFF-LOTE | La reconciliación le pregunta a Koios por todos los TXID en un pedido: 50 en 0,9 s | 2026-12-31 | [SPEC-804](specs/SPEC-804-las-esperas-y-los-reintentos-con-effect.md) §Un pedido por tanda |
| 222-a | La rama de la app instalable, al día con `main`, y la prueba sin conexión como e2e sobre el build | 2026-12-31 | `abc306f`, en `spec-222-pwa` · [SPEC-222](specs/SPEC-222-la-pwa-que-d-065-decidio.md) |
| R0-6 | Vite+ y TypeScript 7, medidos: TypeScript 7 conviene ya; Vite+ ahorra poco | 2026-12-31 | [SPEC-805](specs/SPEC-805-r0-6-vite-plus-y-typescript-7.md) |
| R0-8 | Dónde vivir con Postgres gratis: Neon es el único que cumple | 2026-12-31 | [SPEC-806](specs/SPEC-806-r0-8-donde-vivir-con-postgres-gratis.md) |

## Arreglos chicos

| ID | Qué | Fecha | Dónde |
|---|---|---|---|
| ERR-1 | En las pantallas de un proyecto y en los certificados emitidos, una consulta que falla dice el error y no una lista vacía | 2026-12-28 | `apps/web/CLAUDE.md` §Trampas |
| ERR-2 | Lo mismo en el panel, el avance, los documentos y el registro del developer; sin datos, los contadores van en guión y no en cero | 2026-12-28 | `apps/web/CLAUDE.md` §Trampas |
| ERR-3 | Lo comercial del developer (proyectos, unidades, inversores, capital y contratos) dice el error en vez de una lista vacía o un cero | 2026-12-28 | `CargandoOError`, en `apps/web/CLAUDE.md` §Trampas |
| ERR-4 | Lo mismo en el comprador (comprar, unidades y contrato); si el contrato fallaba, las liberaciones quedaban cargando para siempre | 2026-12-28 | `CargandoOError` |
| TST-1 | El e2e local levanta la API sin `watch`, que la reiniciaba en medio de la suite | 2026-12-28 | `apps/web/playwright.config.ts` |
| TST-2 | El typecheck de `shared` incluye sus tests | 2026-12-29 | `packages/shared/tsconfig.test.json` |
| TST-3 | `test:s3` con una imagen de MinIO que se sigue publicando; las pruebas con Docker y el e2e arman y cierran su entorno solas | 2026-12-29 | `compose.dev.yml`, `scripts/con-docker.sh`, `scripts/e2e-aislado.sh` |
| SES-1 | La sesión vale en todas las pestañas, cerrarla en una las cierra todas y vence a las 24 h | 2026-12-28 | D-114 · [SPEC-606](specs/SPEC-606-la-sesion-por-pestana.md) |
