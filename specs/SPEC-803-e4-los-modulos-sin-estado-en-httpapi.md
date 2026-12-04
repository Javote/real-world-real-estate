# SPEC-803 — E4: los módulos sin estado, al HttpApi

> E4 del [`PLAN-2026-12-02`](PLAN-2026-12-02-la-semana-de-los-tres-frentes.md) §3 (carril E), la
> segunda mitad de R3 de [`PLAN-2026-12-01-stack-nuevo`](PLAN-2026-12-01-stack-nuevo.md). Sobre el
> montaje de [`SPEC-802`](SPEC-802-e3-el-httpapi-delante-de-express.md). El estado vive en
> [`README.md`](README.md).

## Qué pide

`dossier`, `disputas`, `encuestas`, `metricas`, `notificaciones` y `audit`, cada uno: su grupo de
HttpApi en `shared` (por la subruta, no por el índice), handlers de una línea, la ruta oRPC/Express
borrada en el mismo commit y sus métodos de `port.ts` por el cliente fino. **El gate, por módulo:** el
e2e de sus test IDs y coverage 100. El plan lo pensaba en paralelo, un agente por módulo; acá va en
serie, de a un corte por commit (un solo agente, `CLAUDE.md`).

## Cómo se corta

Por lo que el montaje de E3 ya sabe servir, no por módulo entero:

1. **Las lecturas sin cuerpo**, que andan sobre el montaje de hoy (después de `express.json()`).
2. **Las mutaciones con cuerpo**, que piden mover el montaje antes del parser y que `FindMyWay` no le
   robe a oRPC un path estático.
3. **Lo que no es JSON** (el PDF del dossier) y **lo que va sin sesión** (el link público, con su
   limitador por path y un grupo sin `Autorizacion`).

## Hecho

### `dossier`, las lecturas (2026-12-04)

| Endpoint | Regla | Nota |
|---|---|---|
| `GET /notary/kpis` | `soloRol` + `scopeEnQuery` | "lo suyo" sale de `CurrentUser`: el admin ve todo |
| `GET /notary/dossiers/pending` | `soloRol` | estático: dentro del HttpApi le gana a `/:id` sin depender del orden del montaje |
| `GET /notary/dossiers/:id` | `soloRol` | E3 |
| `GET /notary/signatures` | `scopeEnQuery` | el primer query: `limit` 1–100, 20 si falta |
| `GET /investor/units/:id/dossier` | `dueño` vía `Unit` | la primera regla con recurso: un `id` que no es suyo es 403 desde el guard |

- **Los cinco 200 son los de oRPC**, comparados por semántica en el OpenAPI (propiedades, `required`,
  `pattern`, `format`), y el `limit` del query también: `integer`, 1 a 100, `default: 20`.
- **Un query viaja en strings, y el OpenAPI de HttpApi describe ese lado**: `limit` salía `string`, y
  el catálogo del MCP arma con eso la entrada de la tool. `queryConSuTipo`
  (`packages/shared/src/http-api/esquemas.ts`, como `OpenApi.Transform` del endpoint) lo reescribe con
  el JSON Schema del lado del tipo. Todo endpoint con un query numérico lo lleva.
- **Un query que no decodifica es el 400 de oRPC**, con el issue en su clave (`path: ["limit"]`).

## Lo que falta

- `dossier`: firmar y rechazar (con cuerpo; firmar responde 200 o 201 según sea nueva), compartir,
  el PDF y el link público.
- `disputas`, `encuestas`, `metricas`, `notificaciones` y `audit`.
