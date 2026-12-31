# apps/web — el frente

> Se carga solo al tocar este subárbol. Lo transversal está en el `CLAUDE.md` de la raíz.

TanStack **Router** sobre Vite — **SPA, sin SSR** (D-065) · React 19 · Tailwind v4 · Lucide ·
Vitest+happy-dom (jsdom donde no alcanza) · Playwright. El estado vive en `specs/README.md`.

| Dónde | Qué |
|---|---|
| `api/port.ts` | La fachada que leen las pantallas (y los `spyOn` de los tests). **Un método nuevo exige su caso en `api/port.contract.test.ts`** (o, si sale del cliente del contrato, entrar en su `DEL_CONTRATO` y en el test de su módulo, como `port.notificaciones.test.ts`), que lo cruza contra el OpenAPI (`SPEC-111`) |
| `api/transporte.ts` | El único `fetch` con sesión (`fetchConSesion`): Bearer, sesión borrada ante un 401 y `ApiError` para todo lo que no es 2xx. Lo usan `request()` de `port.ts` y el cliente del contrato |
| `api/queries/` | **Toda query sale de una fábrica por entidad** (`proyectoQueries.detalle(id)`…) que devuelve `queryOptions` con la llave, la `queryFn` y el `staleTime`: la llave es de la entidad, no del rol, y loader, componente e invalidación usan la misma. 30 s por defecto; **3 s para todo lo que muestra un anclaje** (`ANCLAJE_MS`: lo que trajo el loader le sirve a la pantalla que monta, no a la que se abre después; D-077, regla 17), con la lista fijada en `queries.test.ts`. Una mutación invalida con `invalidar(queryClient, invalidaciones.<mutación>(…))`: una mutación nueva suma su función ahí y su caso en el test. Los binarios van en `archivoQueries` (`gcTime: 0`, nada los invalida) (SPEC-614) |
| Loaders | **Cada ruta con queries tiene un `loader` que las dispara con `prefetchQuery`, sin `await`**, con las mismas options que lee el componente: lo que sale de la URL, no lo que depende de otra respuesta. Una pantalla nueva suma su loader y su caso en `routes/-loaders.test.ts`. El hover solo precarga sobre un `<Link>`: lo que navega con un `<button>` (las cards) recibe `{...abrir({ to, params })}` de `useAbrirConPrecarga` (`lib/intencion.ts`), que da `onOpen` y un `onIntent` que precarga tras 50 ms de hover, al enfocar o al tocar |
| Rutas con Suspense (`SPEC-615`) | **Las migradas de la Fase 2 esperan**: el `loader` hace `await ensureQueryData` (un 404 pasa por `oNoEncontrado` de `lib/cargaDeRuta.ts` y es `notFound()`), el componente lee con `useSuspenseQuery` sin `enabled` ni `data?.`, y la ruta declara en línea `pendingMs: PENDING_MS` y `pendingComponent`/`errorComponent`/`notFoundComponent` con `RutaCargando`/`RutaConError`/`RutaNoEncontrada` (`components/EstadosDeRuta.tsx`) dentro del `Marco` de la pantalla: nunca un error dibujado como vacío. **En línea, no con un helper que devuelva las opciones**: el code-splitting del router no separa una llamada ni un spread, y el marco entra al JS inicial. Por lo mismo, el archivo de la ruta solo importa de `lib/cargaDeRuta.ts`, no de `EstadosDeRuta`. El `notFoundComponent`, solo si el loader puede lanzar `notFound()`. Su caso va en el bloque *"esperan"* de `-loaders.test.ts`; `montarRuta` la monta entera porque declara `pendingComponent`. Los fixtures del módulo salen de `test/fabrica.ts`, con la forma del cable. Hoy: las 6 del dossier y las 2 de notificaciones |
| `api/claveDeError.ts` | La única traducción de un `ApiError` a una clave del diccionario: `code` que la pantalla nombra, después 403/404, después la genérica |
| `auth/*` | `requireRole`: los AuthGuard role groups de M2-D1 §7.2, en el `beforeLoad` de los seis layouts por prefijo (`investor`, `project`, `developer`, `notary`, `certifier`, `admin`). La pantalla lee la sesión con `Route.useRouteContext()` (SPEC-601). Si la caché tiene el `me` de otro token, la vacía antes de entrar: es de otro usuario |
| `i18n/*` · `i18n/format.ts` | Diccionario propio; moneda y fecha con `Intl` (regla 14). La clave de idioma en `localStorage` es `propnexus.lang`. `dictionary.ts` es es-AR y va en el JS inicial; `en-US.ts` baja con `cargarDiccionario`, y `main.tsx` lo espera antes de montar |
| `lib/observability.ts` | Sentry y PostHog con `import()`, solo si hay DSN o key: un `import` estático de cualquiera de los dos los vuelve a meter en el JS inicial. `programarObservabilidad` los inicia con `requestIdleCallback` después del `first-contentful-paint` (o a los 5 s, si la pestaña no pinta): bajados junto con el render, el LCP del login en un celular simulado pasaba de ~1,7 s a 2,4–3,4 s. Montar o el `onRendered` del router no alcanzan: el navegador queda ocioso antes de pintar. **Los web vitals los mide Sentry** (`tanstackRouterBrowserTracingIntegration`, `tracesSampleRate: 1`): cargas y navegaciones se agrupan por ruta (`/project/$projectId`), y la API continúa la traza por `traceparent`. **Sentry ve a todos los roles** con `setUser({ id })` y el tag `role`, en el mismo `onResolved` que PostHog. **Los errores que atrapa el router llegan por `erroresDeReact`** (`onCaughtError`/`onUncaughtError` de `createRoot` en `main.tsx`): la pantalla de error de TanStack es un error boundary y sin esto Sentry no se entera; redirect y not-found no cuentan. Lo que falla antes de que Sentry baje espera en una cola de 20 (`programarObservabilidad` escucha `error` y `unhandledrejection` hasta entonces). **PostHog es `posthog-js/dist/module.slim` sin extensiones** (en 1.428–1.438 las extensiones vienen todas en un archivo de 49 kB y no se pueden importar sueltas) y **decide por el rol en un solo lugar**: en cada `onResolved` del router lee la sesión; sin sesión, página vista anónima; `buyer` o `developer`, `identify` con el ID opaco y el rol; el resto, nada (`before_send` descarta hasta el `$pageleave`). La identidad se lee de PostHog (`$user_state`, `get_distinct_id()`), no de memoria: sobrevive a una recarga |
| `lib/etiquetas.ts` y los compuestos de `components/` | Lo que se repite entre rutas: los `labels` de `DocumentCard`, `TxidModal` e `ImageGalleryModal`; `PruebaDelPaquete` (raíz, TXID, archivos y camino Merkle), `TarjetaDeProyecto`, `TimelineDelProyecto` y `FiltroDeNotificaciones`. **Lo que usan `validateSearch` o el `loader` va en `lib/`, sin importar componentes** (`categoriaDeNotificacion.ts`): esa parte de la ruta está en el JS inicial y arrastra todo lo que importa |
| `lib/optimista.ts` | Las opciones de `useMutation` para un cambio que se ve antes de que conteste la API: vuelve atrás si falla, los pedidos de la misma clave salen en orden (`scope`) y solo el último refresca. Lo usan `useFavoritos` (`lib/favoritos.ts`), `useMarcarLeida` (`lib/notificaciones.ts`, también baja la campana) y los switches de `ProfileScreen`. **Solo para cambios reversibles y sin peso de prueba**: anclar, atestiguar, aceptar o cerrar un stage esperan a la API (regla 17) |
| Listados con filtro | Al filtrar o buscar queda el resultado anterior con `aria-busy`, no `<Loading />`. Sin Suspense, `placeholderData: keepPreviousData` y `aria-busy={isPlaceholderData}` (`investor.buy`). Con Suspense, el filtro vive en la URL (`validateSearch` + `loaderDeps`) y el componente lee con `useDeferredValue(filtro)`: `aria-busy={filtro !== mostrado}` mientras la consulta nueva suspende (las dos de notificaciones) |
| `styles.css` | Los tokens de M2-D3 en `@theme`. `styles.test.ts` los compara contra el entregable: ningún componente escribe un color, tamaño, radio o sombra literal |
| `components/domain/` | Los componentes de M2-D3 y los patrones de prueba de M2-D4 |
| `components/ui/` | Primitivos de shadcn, de a uno y adaptados a M2-D3 |

**Profundidad de prueba** (M2-D4 §6.1, *"patterns compose, never overlap"*): 1 `VerificationBadge`
· 2 `HashChip`/`StageChips` · 3 `TxidModal`/`AnchoringSuccessModal`/`MerkleRootProof` · 4 audit log
y dossier. Una señal nueva va a una sola profundidad; la historia entera es solo Depth 4. El único
modal que se abre solo es `AnchoringSuccessModal`.

**Dos componentes llevan la regla adentro:** `VerificationBadge` recibe el TXID, no un booleano
(regla 17); `HashChip` recibe el hash completo y trunca 6+4 contando el `0x` (D-069).

**El header es uno** (D-074): `PanelShell` pinta siempre logo + campana + perfil + idioma; con
padre, la pantalla pasa `back`. No reintroducir un `hideBrand`. Login solo lleva el toggle de idioma.

**Sin red, `PanelShell` monta `OfflineBanner`** debajo del header (D-101).

**El armazón vive en el layout, no en la pantalla** (SPEC-601): `PanelShell` (sidebar, header,
`<main>` con el `<Outlet />`, bottom nav) lo monta la ruta de layout y no se desmonta al navegar. La
pantalla envuelve su contenido en `PanelLayout`, que solo publica título, `context`, `back` y
`headerAction` al header. Una pantalla nueva no lleva guard ni `enabled: ready`: el `beforeLoad` del
layout ya resolvió la sesión antes de montarla.

**Una pantalla de detalle no dibuja nada antes de su dato** (`SPEC-110`; en una ruta con Suspense lo hace su `pendingComponent`): hasta que llega, `<Loading />`
dentro de su sección con test ID, y el subtítulo del header va como `context={dato ? valor : null}`.
`null` reserva la línea; dibujar las tarjetas vacías o agregar la línea después hacía saltar el
contenido (CLS de 0,27 a 0,84 en cuatro detalles, 2026-10-06; ahora ≤ 0,05 en las 17 pantallas).

**Mobile-first**: la captura es un teléfono de ~380px; los strings en español son 20-30% más largos,
nada de anchos fijos salvo FAB e íconos.


**El diseño ya está decidido. El trabajo es transcribirlo, no inventarlo.**

`docs/` tiene 70 capturas y un backlog de 53 superficies donde cada una ya trae su path, sus
componentes, sus endpoints y sus test IDs. No hay nada que diseñar y no hay reunión que tener.

## El loop

```
1. abrir la captura           docs/milestone-2-diseno/M2-D2-Screenshots-catalog/<N>-*.png
2. abrir su fila              docs/milestone-3-implementacion/UI-implementation-plan.md  (M2-D5)
3. transcribir                los componentes que la fila nombra, ninguno más
4. endpoints                  los de la fila; si no existen, se crean con la forma que la fila pide
5. test IDs                   los de la fila, literales
6. pnpm precommit
7. commit                     con el ID de M2-D5 entre corchetes
```

**Las capturas se leen.** Son PNG y se abren con la herramienta de lectura: no hay que adivinar
espaciados ni colores mirando prosa.

## Las cinco reglas del loop

1. **Cuando la prosa y la captura difieren, gana la captura.** M2-D3 describe; M2-D2 muestra.
   **Excepción (D-074):** el `GradientHeader` autenticado es siempre logo + campana + perfil +
   idioma. Si la captura omite el logo o las utilidades, no se transcribe esa omisión.
2. **Ningún componente que M2-D3 no defina.** Si hace falta uno nuevo, es una decisión nueva, no un
   archivo nuevo.
3. **Ningún estado que M2-D3 no liste.** *"Never invent new statuses; choose the closest semantic
   mapping."*
4. **Ninguna superficie sin sus test IDs.** Una pantalla sin `data-testid` no está terminada — es
   evidencia que pide el SOM, no un lujo.
5. **Los tokens no se eligen, se transcriben.** El hex de M2-D3 es normativo.

## Lo que la captura pide y el contrato no da

**Sin dato, no se dibuja** (regla 17 llevada a los datos). La deuda se declara en el prop que no se
puede llenar. Antes de declarar un dato ausente, mirá el esquema: el "Price from" existía a nivel
unidad.

| Qué falta | Dónde | Qué costaría |
|---|---|---|
| Pill de estado del investor y StatCards de `/developer/investors` | `InvestorCard` prop `status` | `investorDirectoryEntrySchema` no expone `status` |
| "Price from" en el listado del investor | `ProjectCard` prop `priceLabel` | `GET /projects` no agrega el mínimo de las unidades (`GET /developer/projects` sí) |
| Rating del developer (capturas 6-7, 59-60) | — | **No se construye** (D-094) |
| KPI "Active investors" y "Verified events" (33/34) | `developer.index.tsx` | `developerKpisSchema` no los expone |
| `DocumentCard` completo en los artefactos del dossier | dossier de investor y notary | `dossierArtifactSchema` no trae `filename`/`uploadedAt`/`format` |
| Miniatura por etapa en "Stage Detail" (45) | `developer.progress.tsx` | `developerProgressItemSchema` no referencia evidencia |

## Trampas

- **En una pestaña oculta TanStack Query no reintenta** (`focusManager`): si el primer `/auth/me`
  falla, el `beforeLoad` espera con la pantalla en blanco hasta que la pestaña se ve, y ahí sigue
  solo. No es un cuelgue (visto el 2026-10-02 probando la PWA desde la extensión de Chrome).
- **`public/sw.js` tiene dos líneas que reescribe el build** (`const VERSION = 'dev'` y
  `const PRECACHE = []`, `src/lib/swPrecache.ts`): no se les cambia la forma, o el build falla.
- **Una pantalla sin Suspense distingue los tres casos por el dato**: sin `data`, `<CargandoOError error={error} />`
  (el error si la consulta falló, si no la carga); con `data`, la lista o el vacío. Con `isPending` solo, una
  consulta que falla se ve como vacía. Un contador sin dato va en `panel.emptyValue`, nunca en 0.
- **Leaflet da `z-index` 400–1000 a sus capas**: todo contenedor de mapa lleva `isolate` o tapa los
  diálogos.
- **Un token nuevo de texto, espaciado o sombra va también a `lib/cn.ts`**: `tailwind-merge` no lee el
  CSS, y sin él `text-caption` pasa por un color y `cn()` lo borra en silencio. `cn.test.ts` lo exige.
- **`dialog.tsx` trae `sm:max-w-lg` y `twMerge` no lo pisa con un `max-w-*` sin variante**: un
  diálogo más ancho lo pide en `sm:`.
- **El ícono por defecto de Leaflet sale roto en producción** (Vite no publica su carpeta): las
  imágenes se importan como assets (`usarIconoPublicado`).
- **Un contenedor dentro del portal de Radix se monta un render tarde**: un efecto que lo necesite
  lo recibe como estado (`ref={setContenedor}`), no con `useRef`.
- **Dos `import()` concurrentes de un módulo con `vi.mock` dan dos instancias**: montá el mapa con un
  solo render en los tests.
- **El front no importa valores de `@plataforma/shared` por el índice** (es CJS): los tests pasan y
  el navegador falla. Ver `packages/shared/CLAUDE.md`.
- **`styles.test.ts` colecciona una cantidad de tests que varía entre corridas**, sin fallar nunca.
  Si un día falla de verdad, empezá por ahí.
- **`.find()` sobre eventos en orden ascendente devuelve el más viejo**: para el estado actual, el
  último (`anclajeVigenteDelStage`).
- **Una acción de audit sin clave en el diccionario se muestra en crudo**: una acción nueva de
  `writeAuditLog` lleva su `audit.action.*` en los dos idiomas.
- **Un `*.test.tsx` en `src/routes/` lleva prefijo `-`**, o el generador de rutas lo trata como ruta.
- **Los E2E esperan a que React monte** (`waitForHydration`): un click antes hace submit nativo y
  parece un fallo de backend.
- **`test.fail()` a nivel `describe` marca todos los tests que siguen**: va dentro del cuerpo.
- **Selectores accesibles** (`getByLabel`, `getByRole`): fallan cuando la accesibilidad está mal.
- **Lo que tiene que cambiar junto con el render no va en un `useEffect`**: el efecto corre después
  de pintar, y un test que lee el DOM apenas aparece el texto falla de vez en cuando (pasó con
  `document.documentElement.lang`). Se escribe donde cambia el estado (`vigenteCon`).
- **Una regla CSS con nombre de utilidad de Tailwind pelea con el orden del archivo.**
- **`Link` de TanStack pinta activo por prefijo**: el tab índice pide `activeOptions.exact`.
- **Vitest corre en happy-dom; un archivo que lo necesite pide jsdom** con `// @vitest-environment jsdom`
  y el porqué. Hoy son dos: happy-dom valida formularios más estricto que un navegador (invite) y
  arma una `FileList` en un `drop` sin archivos (`FileDropzone`). Un test que pasa en happy-dom
  puede no ejercitar su rama: **la coverage es la que avisa**. Y una rama que se cubría porque
  jsdom era lento (el `return` del debounce de `investor.buy`) deja de cubrirse: si CI baja del 100%
  y en local no, `CI=true pnpm exec vitest run --coverage --maxWorkers=4` lo reproduce. `test:a11y`
  sigue en jsdom.
- **Los archivos de test comparten el proceso y la ventana**; `src/test/testing-library-setup.ts` la
  limpia antes de cada uno. Uno con `vi.mock`, `vi.doMock` o `vi.resetModules` corre aislado solo
  (`vitest.config.ts`). Si un test falla solo en la suite,
  `pnpm exec vitest run --sequence.shuffle.files --sequence.seed=<n>` repite un orden.
- **Biome necesita `css.parser.tailwindDirectives`** para parsear `@theme`.
- **En dev `/api` va por el proxy de Vite; en producción por `VITE_API_ORIGIN`**: si la consola dice
  CORS, falta `WEB_ORIGIN` en la API (`specs/RUNBOOK-deploy.md`).
- **Los E2E entran con la password del seed** (`e2e/_credenciales.ts`), nunca con un literal.
- **Un test ID que M2-D5 no lista va a `FUERA_DEL_BACKLOG`** (`scripts/check-testids.mjs`), con su
  porqué: `precommit` no corre `testids` y CI se pone rojo en Lint.
- **Un E2E que sube evidencia firma con un autenticador virtual** (`conAutenticadorVirtual` antes
  de entrar, `anclarFirmando` en vez del click): solo Chromium tiene WebAuthn por CDP. Las passkeys
  que dejó otro test no están en este autenticador, y `anclarFirmando` registra una acá (D-112).
- **`INV-SURVEY-NPS-001` responde la encuesta del seed, y se responde una sola vez**: corre solo en
  el proyecto `mobile`, y para correrlo de nuevo en local, `pnpm db:seed` la reabre.
- **Si los E2E locales fallan en masa y en CI pasan, es la `dev.db`**: `pnpm db:seed` suma sobre lo
  que hay, no limpia. Una base vieja se aparta del seed de CI (2026-10-21: la etapa 1 de Torre A
  estaba `Completed` en local y es `InProgress` en CI). La base de CI: apartar la `dev.db` y
  `pnpm db:migrate && pnpm db:seed`.
- **Playwright reusa lo que ya escucha en 8787 y 3000**: un `pnpm dev` levantado a mano no trae
  `LOGIN_RATE_LIMIT_MAX` y la suite cae en masa en el login. Antes de `pnpm e2e`, los puertos libres.
- **El E2E corre test por test en paralelo** (`fullyParallel`): 4 workers en local (1 si la máquina ya está cargada), y en CI 4 shards
  de un worker, cada uno con su propia base. Un test que depende del orden o de lo que escribió otro
  falla tarde o temprano: cada test arranca del seed. En CI bloquea el deploy; `a11y.spec.ts` va en
  su propio job y no bloquea (`SPEC-112`).
- **El E2E local levanta la API sin `watch`**: con él se reiniciaba en medio de la suite y los tests fallaban
  sueltos en el login con "No se pudo conectar con la API". Un `pnpm dev` ya abierto se reusa, y ese sí lo trae.
- **`montarRuta` cuelga la pantalla del layout de su prefijo**, con el `requireRole` real: un test
  que la monta en un path inventado (`/perfil`) se queda sin header.
- **El TBT de Lighthouse en modo simulado no es el de la CPU limitada de verdad**: en el login daba
  90–140 ms y con `Emulation.setCPUThrottlingRate` 4× da 0. Para comparar pantallas con sesión, Playwright
  con CDP (CPU 4×, 150 ms de latencia, 1,6 Mbps) y `PerformanceObserver` de `longtask` y `layout-shift`.
- **PostHog descarta los eventos de un navegador automatizado sin avisar**: headless, o con
  `navigator.webdriver`. Para ver qué manda, Playwright con `headless: false`,
  `--disable-blink-features=AutomationControlled`, `localStorage.ph_debug = 'true'` y los `POST` a
  `posthog.com` abortados con `page.route`, para no ensuciar los datos reales.
- **`parentRoute` de TanStack no está resuelto antes de `addChildren`**: para armar un árbol a mano,
  separá los hijos vos.

## Comandos

```bash
pnpm --filter web dev             # SPA en :3000 (puertos en ports.ts), con proxy a la API
pnpm --filter web test            # vitest
pnpm --filter web build           # dist/ — lo que se publica como static site
pnpm e2e:aislado <archivo o -g "TEST-ID">  # lo normal en local: base sembrada y puertos propios, y limpia al salir
pnpm --filter web e2e:ui          # playwright interactivo
pnpm --filter web e2e:evidencia   # la suite con video de cada test (sin esto, solo lo que falla)
E2E_BUILD=1 pnpm --filter web e2e # sobre el build (`pnpm build` antes), como en CI; no reusa un `pnpm dev`
pnpm --filter web test:a11y       # vitest con axe después de cada test (SPEC-112)
pnpm --filter web e2e a11y        # axe en el navegador real
```

**Una violación de accesibilidad conocida se registra en `a11y/hallazgos.ts`, no se silencia**, con
la spec que la cierra; al arreglarla, se borra su fila en el mismo commit. `test:a11y` no bloquea.
