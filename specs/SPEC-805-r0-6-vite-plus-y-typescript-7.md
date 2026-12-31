# SPEC-805 — R0-6: Vite+ y TypeScript 7, medidos

> Medido el 2026-12-31 sobre una copia descartable de `bc6c7f7`, en una Mac de 12 núcleos y con Node 22.23.4. No cambió nada
> del repo. Es el insumo de R1 ([`PLAN-2026-12-01`](PLAN-2026-12-01-stack-nuevo.md) §5).

## TypeScript 7.1.2: conviene, y puede entrar solo

Typecheck completo, sin caché. **Cero errores en los cuatro paquetes, sin tocar una línea.**

| Paquete | TS 6 | TS 7 |
|---|---|---|
| `shared` | 2,1 s | 0,4 s |
| `cardano` | 4,6 s | 0,6 s |
| `api` | 20,4 s | 3,2 s |
| `web` | 18,8 s | 1,5 s |

- **Lo que emite es igual** en `api` (149 archivos) y `cardano` (20). En `shared` cambian 13 de 94: los que se miraron son
  `.d.ts` con las claves de un objeto en otro orden.
- El typecheck es el paso más lento de `precommit`.
- **Sin medir:** `@effect/tsgo`, y si el editor de cada uno lo soporta.

## Vite+ 1.12.0: funciona, y ahorra poco

Trae Vite 8.4.5, Vitest 5.1.2, Oxlint 1.99 y Oxfmt 0.84. `vp migrate` tardó 55 s, tocó 328 archivos (casi todo, formato) y
dejó 29 avisos para revisar a mano, 13 de ellos por mocks de clases.

| Suite con coverage | Vitest 4 | Vite+ | Tests |
|---|---|---|---|
| `shared` | 16,4 s | 10,9 s | 345 de 345, coverage 100 |
| `cardano` | 40,8 s | 32,7 s | 224 de 224, coverage 100 |
| `api` | 75,4 s | 69,3 s | 1487 y 3 salteados en las dos, coverage 100 |
| `web` | 65,7 s | 41,2 s | 2158 de 2158, **99,87 % de ramas: 3 sin cubrir** |

- Una corrida de cada una y con la máquina cargada: sirven para el orden de magnitud. En la web, la de Vitest 4 corrió sin
  `docs/` y se salteó `styles.test.ts`, así que esa fila no compara lo mismo.
- **El umbral de 100 se rompe en la web** por 3 ramas que Vitest 5 cuenta distinto. Hay que probarlas en R1.
- Hay una sola copia de Vitest (5.1.2).
- `vp build` tarda lo mismo que hoy (6,3 s contra 6,9 s).
- Lint: `biome check` 3,1 s; `vp lint` más `vp fmt --check`, 3,3 s. Las reglas no son las mismas: `vp lint` da avisos nuevos.

## Qué se recomienda

1. **TypeScript 7 primero, en su propio commit.** Es lo que más se nota y no arrastra a nadie.
2. **Vite+ después, y solo si el dueño quiere una sola herramienta.** Por velocidad no se justifica: gana segundos y cuesta
   un diff de 328 archivos. **Vitest 5 se puede tomar sin Vite+.**
3. **pnpm:** el plan dice 11 y la última publicada es la 12.31. R1 decide cuál; no se midió. Node 26 tampoco.
