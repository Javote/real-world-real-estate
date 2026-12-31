# SPEC-806 — R0-8: dónde vivir con Postgres gratis

> Leído el 2026-12-31 en la página oficial de cada proveedor. No se abrió ninguna cuenta, así que **no hay latencias ni
> arranques medidos**. Es el insumo de R7, que espera el sí del dueño.

## Lo que hace falta

Gratis, sin vencimiento, en `us-west-2` junto a Render (D-040). Las bases de hoy pesan **0,9 MB** (Preprod) y **0,7 MB**
(mainnet): el espacio no decide nada.

| Proveedor | Espacio | Qué pasa sin uso | `us-west-2` | Sirve |
|---|---|---|---|---|
| **Neon** | 1 GB por proyecto | se suspende a los 5 min y se despierta sola | sí | **sí** |
| Supabase | 500 MB, 2 proyectos | **se pausa a la semana**, y hay que reactivarla a mano; sin backups | sin comprobar | no |
| Render | 1 GB, una por workspace | **vence a los 30 días** y se borra 14 después; sin backups | sí | no |
| Aiven | sin comprobar | se apaga sin actividad; 20 conexiones | no se elige | no |
| PlanetScale | — | desde 5 USD por mes | — | no es gratis |
| Prisma Postgres | sin comprobar | 200 mil operaciones por mes | sin comprobar | el segundo a mirar |

## Neon, con sus límites

- **100 horas de cómputo por proyecto y por mes**, que son 400 horas a 0,25 CU. Un mes tiene 720: **la base no puede quedar
  despierta siempre**. Un monitor que consulte la base cada menos de 5 minutos se come el cupo.
- **5 GB de tráfico por mes**; pasado eso, se suspende hasta el mes siguiente.
- **Restaurar llega hasta un día atrás**: el backup propio antes de tocar producción (`stack.md` §8b) sigue haciendo falta.
- Preprod y mainnet, en dos proyectos: cada uno con su cupo.
- Si algo se queda corto, el plan pago cobra por uso: 0,106 USD por hora de cómputo y 0,35 USD por GB al mes.

## Qué se recomienda

**Neon, si R7 se hace.** Pero nada de esto obliga a hacerlo: Turso no tiene hoy un problema de espacio ni de costo, y lo que
gana Postgres son las transacciones de verdad (`PLAN-2026-12-01` §1, decisión 5).

**Antes de decidir hay que medir, con una cuenta del dueño:** cuánto tarda la base en despertarse, cuánto un viaje desde
Render, y si `/health` y la reconciliación la mantienen despierta.

Fuentes: [Neon, planes](https://neon.com/docs/introduction/plans) y [regiones](https://neon.com/docs/introduction/regions) ·
[Supabase](https://supabase.com/pricing) · [Render](https://render.com/docs/free) ·
[Aiven](https://aiven.io/docs/platform/concepts/free-plan) · [PlanetScale](https://planetscale.com/pricing) ·
[Prisma](https://www.prisma.io/pricing)
