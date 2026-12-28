# Fallas de tests, pruebas y CI

Todo lo que falla en un test, en una prueba o en CI se anota acá apenas se ve (dueño, 2026-12-22): lo que
era un error del código, lo que falla solo en local y lo que falla a veces. Una línea por falla, la más
nueva arriba; si se repite, se suma la fecha a la que ya está. La causa se comprueba antes de escribirla:
si no se sabe, dice "sin confirmar". Sin datos de personas ni claves: el repo es público.

**Estado:** `abierta` (se puede arreglar y nadie lo hizo) · `se convive` (se sabe esquivar) · `resuelta`.

| Fecha | Dónde | Qué falló | Causa | Estado |
|---|---|---|---|---|
| 2026-12-28 | e2e local, `developer-contracts` en `mobile` | Falló una vez, en la primera corrida contra una base nueva | sin confirmar: a la vez un script de prueba escribía en la misma base con `sqlite3`. Después, 7 de 7 en verde, también con cuatro a la vez | se convive |
| 2026-12-28 | CI, Semgrep (`c469b1b`) | El job quedó más de 20 minutos en el `checkout`, con los otros 13 en verde, y sin su final Render no despliega | sin confirmar: el runner de GitHub, que ese día no informaba problemas. El job no tiene `timeout-minutes` | se convive: el push siguiente cancela la corrida e incluye el commit |
| 2026-12-28 | e2e local, en un carril | Los 2 tests de subir evidencia de `evidence-flow.spec.ts`, en móvil y escritorio: *"No se pudo subir. Probá de nuevo."* | La passkey se verifica contra `WEB_ORIGIN`, que por defecto es el puerto 3000, y la web del carril corre en otro. Con el origen del carril, 10 de 10 | resuelta: `scripts/carril.sh` escribe `WEB_ORIGIN` |
| 2026-12-28 | tests de la API, local | 3 tests por el tope de 5 s (`anchor-coverage`, `instrumentation`, `seed-demo`) | La suite corrió a la vez que la de la web, con la carga de la máquina en 74 sobre 12 núcleos. Sola, 1418 de 1418 | se convive: la suite de la API va sola |
| 2026-12-28 | `pnpm install`, local | Sumar una dependencia reescribió en `pnpm-lock.yaml` cosas ajenas: la entrada de `vitest` y, en `libsql`, se perdió la lista `cpu` | Reproducido en una copia: pnpm 9.15 resuelve de nuevo `vitest` con lo que hoy dice el registro; lo de `cpu` pasa solo con `--prefer-offline`, que usa metadatos viejos de la caché | se convive: mirar el diff del lockfile, dejar solo lo propio y validarlo con `pnpm install --frozen-lockfile` |
| 2026-12-28 | prueba de MCP-TOK, Preprod; en los logs, también mainnet el 2026-12-22 | Tres etapas de `Torre Contrato v2 (test)` salen `Pending`, y sus transacciones están en la cadena desde el 2026-12-22 | La API arrancó con el anclaje `disabled` y no reintentaba, así que la lectura no reconciliaba: en Preprod, un `Transport error` de Koios (qué lo cortó, sin confirmar: el log no guardaba la causa); en mainnet, un `429`, y quedó sin anclaje de 19:46 a 21:33 UTC | resuelta el mismo día: reintenta al arrancar y en cada uso, y loguea la causa (D-075) |
| 2026-12-22 | e2e local | 4 de 6 tests en el login: *"No se pudo conectar con la API"* | Sin `E2E_BUILD=1`, Playwright levanta `pnpm dev`, que corre la API con `tsx watch` y la reinicia en medio de la corrida. Con la API sin `watch` y una base recién sembrada, 6 de 6 con el mismo código. Vista también el 2026-10-02 | abierta: que `playwright.config.ts` levante la API sin `watch` |
| 2026-12-22 | `packages/shared`, local | 8 tests rojos después de un typecheck verde: un export que se movió de archivo y un campo nuevo | `packages/shared/tsconfig.json` excluye `*.test.ts`: un import roto en un test de `shared` se ve recién al correrlo | abierta: un `tsconfig.typecheck.json` como el de la API |
| 2026-12-22 | prueba a mano, local | El visor dice *"No se pudo cargar el documento PDF"* | Los PDF que hay en local son de prueba, de 38 a 51 bytes, y no son documentos completos. Con un PDF real se ve | se convive: probar el visor con un PDF real |
| 2026-12-16 | CI, `pnpm audit` (`7d8c3d7`) | El gate en crítico frenó el deploy de un commit que era solo documentación | Aviso crítico nuevo sobre Vite: el rojo llega sin que cambie el código | resuelta en `203c4f0` (vite 8.1.7) |
| 2026-12-16 | `reconcile.yml` contra producción | *"Login y reconciliar"* salió con código 22: `curl` recibió un error HTTP | sin confirmar | se convive: las corridas siguientes salieron bien |
| 2026-12-04 | CI, tests de la API y test IDs (`6a01166`) | Tests de la API y un test ID que M2-D5 no lista | El test ID faltaba en `FUERA_DEL_BACKLOG`: `precommit` no corre ese control. La de la API fue `test/http-api.test.ts`, sin confirmar por qué | resuelta el mismo día |
| 2026-12-04 | CI, coverage de `shared` (`affb90c`, `7ad3da6`) | 98–99 %, por debajo del 100 % que se exige | Entró código de `shared` sin test propio; qué líneas, sin confirmar. `precommit` no mide coverage | resuelta el mismo día |
