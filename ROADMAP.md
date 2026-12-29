# ROADMAP — lo entregado

**Lo que falta está en [`CLAUDE.md`](CLAUDE.md) §Pendiente, y solo ahí** (dueño, 2026-12-28). Acá queda lo que se
terminó, una línea por tarea: al cerrar una, su fila se borra de allá y se anota acá, en el mismo commit. Lo anterior a
diciembre de 2026, en `specs/README.md`.

## La devolución de M4

**Entregada.** Catalyst ya tiene todo lo de M3 y las tres respuestas de M4; falta que conteste (dueño, 2026-12-28).
Las observaciones del revisor eran tres: firmantes y porcentajes, plazos y respaldo, y evidencia sin firma. Lo que
sigue se llama **Post M4**: hoy en la app publicada firma solo el operador.

### Las tres observaciones, en el contrato y en la API

| ID | Qué | Fecha | Dónde |
|---|---|---|---|
| M4-F1 | El contrato v2: firmantes M-de-N, plazo con respaldo y peso por etapa | 2026-12-04 | `67307fc` · [SPEC-901](specs/SPEC-901-firmantes-pesos-y-plazos-en-el-validador.md) |
| M4-F2 | El adaptador habla v1 y v2: el piloto sigue verificable tal como está | 2026-12-04 | `96801f5` |
| M4-F3 | Peso, firmantes y plazo en el alta (por API y MCP) y el avance ponderado | 2026-12-04 | `affb90c` |
| M4-F4 | La evidencia se firma con passkey al subirla; sin firma se rechaza | 2026-12-04 | `6a01166` · `9ead6f2` |
| M4-F5 | Probado en Preprod y publicado; `reading-of-the-som.md`, el whitepaper v1.1 y los PDF 2 y 3 de M4, revisados | 2026-12-09 | `0da4479` · `12f9587` · en mainnet, v2 está apagado hasta `G5` desde el 2026-12-18 (`45c3660`, D-113) |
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

## Post M4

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

## Archivos comunes: solo se agrega, y rebase antes del push

- `packages/shared/src/http-api/index.ts` (el `.add(<Grupo>)` de `Api`) y `apps/api/src/platform/http-api.ts`
  (el `Layer.provide` del grupo). **Un módulo nuevo pone sus handlers en `modules/<módulo>/http-api.ts`**
  y en `platform/http-api.ts` suma una línea: así dos carriles no editan el mismo bloque.
- `apps/web/src/i18n/dictionary.ts` y `en-US.ts`: cada tarea agrega sus claves junto a las de su pantalla.
- `apps/web/src/api/port.ts` y `port.contract.test.ts`; `apps/api/test/http-api.test.ts` y
  `packages/shared/src/http-api/http-api.test.ts` (las listas de rutas esperadas).
- **Generados: no se mergean, se regeneran después del rebase**: `apps/api/api-docs/propnexus.openapi.json`
  (`pnpm --filter @plataforma/api docs:openapi`).
