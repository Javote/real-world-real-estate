import type { Montaje } from "../../src/lib/route-inventory.js";

/** Un montaje de Express con una sola ruta, para probar qué dice el inventario de ella. */
export const montajeCon = (clave: string): Montaje[] => [
  {
    prefijo: "/api/v1",
    guardsDeRouter: [],
    rutas: new Map([
      [
        clave,
        [{ kind: "authenticate" }, { kind: "authorize", roles: ["developer"], acceso: "soloRol" }]
      ]
    ]),
    handlers: new Map(),
    idempotentes: new Set()
  }
];
