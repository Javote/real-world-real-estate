import type { ClaseDeAgente, Guard } from "@plataforma/shared/contract";
import { MONTAJE } from "../app.js";
import {
  type GuardDescriptor,
  leerGuard,
  type ReglaDeAcceso,
  type ReglaSimple
} from "../middlewares/auth.js";
import type { MetaDeProcedimiento } from "../middlewares/guard-orpc.js";
import { CLASE_DE_AGENTE_EN_EXPRESS } from "../platform/agente.js";
import type { RutaParaAgente } from "../platform/catalogo-de-tools.js";
import { atiendeElHttpApi, rutasDelHttpApi } from "../platform/http-api.js";
import { idempotente } from "../platform/idempotencia.js";
import { PREFIJO_API, routerRaiz } from "../platform/router.js";
import { en } from "./arrays.js";

type Capa = {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
  handle: unknown;
};

export type Montaje = {
  prefijo: string;
  guardsDeRouter: GuardDescriptor[];
  rutas: Map<string, GuardDescriptor[]>;
  handlers: Map<string, unknown>;
  /** Las rutas que aceptan `Idempotency-Key`: llevan `idempotente` en su stack (SPEC-701 R3). */
  idempotentes: Set<string>;
};

export function ramas(acceso: ReglaDeAcceso): ReglaSimple[] {
  return typeof acceso !== "string" && "alguna" in acceso ? [...acceso.alguna] : [acceso];
}

export function describirSimple(regla: ReglaSimple): string {
  if (regla === "soloRol") return "soloRol";
  if ("proyecto" in regla) {
    const s = regla.proyecto;
    const origen = "via" in s ? `${s.via}:${s.param}${s.en === "body" ? "@body" : ""}` : s.param;
    return `proyecto(${origen} → ${regla.membresias.join("|")})`;
  }
  if ("scopeEnQuery" in regla) return `scope(${regla.scopeEnQuery})`;
  return `dueño(${regla.dueño.via}:${regla.dueño.param})`;
}

export function describirAcceso(acceso: ReglaDeAcceso): string {
  const partes = ramas(acceso).map(describirSimple);
  return partes.length === 1 ? en(partes, 0) : `alguna[${partes.join(" | ")}]`;
}

export function describir(guard: GuardDescriptor): string {
  if (guard.kind === "authenticate") return "auth";
  return `autoriza(rol(${guard.roles.join("|")}) · ${describirAcceso(guard.acceso)})`;
}

function scopeEnIngles(scope: string): string {
  return scope
    .replace("cualquier membresía", "any membership")
    .replace(/= usuario\b/, "= current user");
}

function describeRuleEn(regla: ReglaSimple): string {
  if (regla === "soloRol") return "role only";
  if ("proyecto" in regla) {
    const s = regla.proyecto;
    const origen = "via" in s ? `${s.via}:${s.param}${s.en === "body" ? "@body" : ""}` : s.param;
    return `project(${origen} → ${regla.membresias.join("|")})`;
  }
  if ("scopeEnQuery" in regla) return `scope(${scopeEnIngles(regla.scopeEnQuery)})`;
  return `owner(${regla.dueño.via}:${regla.dueño.param})`;
}

export function describeGuardEn(guard: GuardDescriptor): string {
  if (guard.kind === "authenticate") return "authenticated";
  const partes = ramas(guard.acceso).map(describeRuleEn);
  const acceso = partes.length === 1 ? en(partes, 0) : `any of[${partes.join(" | ")}]`;
  return `authorize(role(${guard.roles.join("|")}) · ${acceso})`;
}

export function leerMontaje(): Montaje[] {
  return MONTAJE.map(({ prefijo, router }) => {
    const guardsDeRouter: GuardDescriptor[] = [];
    const rutas = new Map<string, GuardDescriptor[]>();
    const handlers = new Map<string, unknown>();
    const idempotentes = new Set<string>();

    for (const capa of (router as unknown as { stack: Capa[] }).stack) {
      if (!capa.route) {
        const guard = leerGuard(capa.handle);
        if (guard) guardsDeRouter.push(guard);
        continue;
      }

      const propios = capa.route.stack
        .map((s) => leerGuard(s.handle))
        .filter((g): g is GuardDescriptor => g !== null);
      const path = `${prefijo}${capa.route.path}`.replace(/\/$/, "") || "/";
      const terminal = capa.route.stack.at(-1)?.handle;
      const conClave = capa.route.stack.some((s) => s.handle === idempotente);

      for (const metodo of Object.keys(capa.route.methods)) {
        const clave = `${metodo.toUpperCase()} ${path}`;
        rutas.set(clave, [...guardsDeRouter, ...propios]);
        handlers.set(clave, terminal);
        if (conClave) idempotentes.add(clave);
      }
    }

    return { prefijo, guardsDeRouter, rutas, handlers, idempotentes };
  });
}

type ProcedimientoOrpc = {
  "~orpc": {
    route: { method?: string; path?: string };
    meta: MetaDeProcedimiento;
    handler: unknown;
  };
};

const esProcedimiento = (x: unknown): x is ProcedimientoOrpc =>
  typeof x === "object" &&
  x !== null &&
  "~orpc" in x &&
  "handler" in (x as ProcedimientoOrpc)["~orpc"];

/** La `meta` de cada procedimiento del router oRPC, por método y path en la forma de Express. */
function metasOrpc(router: object, prefijo: string): Map<string, MetaDeProcedimiento> {
  const metas = new Map<string, MetaDeProcedimiento>();

  const recorrer = (nodo: object) => {
    for (const hijo of Object.values(nodo)) {
      if (!esProcedimiento(hijo)) {
        recorrer(hijo as object);
        continue;
      }
      const { route, meta } = hijo["~orpc"];
      const path = `${prefijo}${route.path ?? ""}`.replace(/\{(\w+)\}/g, ":$1");
      metas.set(`${route.method ?? "POST"} ${path}`, meta);
    }
  };
  recorrer(router);
  return metas;
}

/** Los procedimientos del router oRPC, con el guard de su `meta` en la forma de Express. */
export function leerRouterOrpc(
  router: object,
  prefijo: string = PREFIJO_API
): Map<string, GuardDescriptor[]> {
  const rutas = new Map<string, GuardDescriptor[]>();
  for (const [clave, { guard }] of metasOrpc(router, prefijo)) {
    if (!guard) throw new Error(`${clave} no declara guard`);
    rutas.set(clave, guardsDeLaRegla(guard));
  }
  return rutas;
}

/** Una regla de D-088 del contrato (oRPC o HttpApi), en la forma de los guards de Express. */
function guardsDeLaRegla(guard: Guard): GuardDescriptor[] {
  return "sinSesion" in guard
    ? []
    : [{ kind: "authenticate" }, { kind: "authorize", roles: guard.roles, acceso: guard.acceso }];
}

/** Los endpoints del HttpApi (E3), por método y path en la forma de Express, con su regla. */
export function leerHttpApi(): Map<string, { guards: GuardDescriptor[]; clase: ClaseDeAgente }> {
  return new Map(
    rutasDelHttpApi().map(({ metodo, path, regla, clase }) => [
      `${metodo} ${path}`,
      { guards: guardsDeLaRegla(regla), clase }
    ])
  );
}

/**
 * Las rutas de Express, del router oRPC y del HttpApi, juntas. Una ruta con dos dueños es un error, y
 * también una que el HttpApi atendería por ella.
 */
export function rutasConGuards(router: object = routerRaiz): Map<string, GuardDescriptor[]> {
  const todas = new Map<string, GuardDescriptor[]>();
  for (const { rutas } of leerMontaje()) {
    for (const [clave, guards] of rutas) todas.set(clave, guards);
  }
  for (const [clave, guards] of leerRouterOrpc(router)) {
    if (todas.has(clave)) throw new Error(`${clave} está en Express y en el router oRPC`);
    todas.set(clave, guards);
  }
  const deOtros = [...todas.keys()];
  for (const [clave, { guards }] of leerHttpApi()) {
    if (todas.has(clave)) throw new Error(`${clave} está en el HttpApi y en otro router`);
    todas.set(clave, guards);
  }
  // El HttpApi atiende antes que oRPC y que Express: un `/:id` suyo no puede tragarse un path de ellos.
  const atiende = atiendeElHttpApi();
  for (const clave of deOtros) {
    const [metodo = "", path = ""] = clave.split(" ");
    if (atiende(metodo, path.replaceAll(/:[^/]+/g, "x"))) {
      throw new Error(`${clave} lo atiende el HttpApi antes que su router`);
    }
  }
  return todas;
}

export function matrizViva(router: object = routerRaiz): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const [clave, guards] of rutasConGuards(router)) {
    salida[clave] = guards.map(describir).join(" + ") || "—";
  }
  return salida;
}

/**
 * La clase de agente que declara cada ruta montada (SPEC-701 R2): la de su `meta` si es del router
 * oRPC, su anotación si es del HttpApi, la de `CLASE_DE_AGENTE_EN_EXPRESS` si no. `undefined` es que no declara ninguna.
 */
export function clasesDeAgenteDeclaradas(
  router: object = routerRaiz
): Map<string, ClaseDeAgente | undefined> {
  const metas = metasOrpc(router, PREFIJO_API);
  const httpApi = leerHttpApi();
  const clases = new Map<string, ClaseDeAgente | undefined>();
  for (const clave of rutasConGuards(router).keys()) {
    clases.set(
      clave,
      metas.get(clave)?.agente ?? httpApi.get(clave)?.clase ?? CLASE_DE_AGENTE_EN_EXPRESS[clave]
    );
  }
  return clases;
}

/**
 * La clase y los roles de cada ruta montada, lo que el catálogo de tools necesita (SPEC-701 P2). Los
 * roles son los de su `authorize`; sin `authorize`, ninguno.
 */
export function rutasParaAgente(router: object = routerRaiz): Map<string, RutaParaAgente> {
  const clases = clasesDeAgenteDeclaradas(router);
  const rutas = new Map<string, RutaParaAgente>();
  for (const [clave, guards] of rutasConGuards(router)) {
    const autoriza = guards.find((g) => g.kind === "authorize");
    rutas.set(clave, {
      clase: clases.get(clave) ?? "nunca",
      roles: autoriza ? autoriza.roles : []
    });
  }
  return rutas;
}

/** Fail-closed: una ruta sin clase, o que no existe, es `nunca`. */
export function claseDeAgente(clave: string, router: object = routerRaiz): ClaseDeAgente {
  return clasesDeAgenteDeclaradas(router).get(clave) ?? "nunca";
}
