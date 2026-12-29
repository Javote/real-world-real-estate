import type { ClaseDeAgente, Guard } from "@plataforma/shared/contract";
import { MONTAJE } from "../app.js";
import {
  type GuardDescriptor,
  leerGuard,
  type ProjectSource,
  type ReglaDeAcceso,
  type ReglaSimple
} from "../middlewares/auth.js";
import { CLASE_DE_AGENTE_EN_EXPRESS } from "../platform/agente.js";
import type { RutaParaAgente } from "../platform/catalogo-de-tools.js";
import { atiendeElHttpApi, rutasDelHttpApi } from "../platform/http-api.js";
import { idempotente } from "../platform/idempotencia.js";
import { en } from "./arrays.js";

type Capa = {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
  handle: unknown;
};

export type Montaje = {
  prefijo: string;
  guardsDeRouter: GuardDescriptor[];
  rutas: Map<string, GuardDescriptor[]>;
  /** Las rutas que aceptan `Idempotency-Key`: llevan `idempotente` en su stack (SPEC-701 R3). */
  idempotentes: Set<string>;
};

export function ramas(acceso: ReglaDeAcceso): ReglaSimple[] {
  return typeof acceso !== "string" && "alguna" in acceso ? [...acceso.alguna] : [acceso];
}

/** De dónde sale el proyecto: la entidad y el param, y `@body` o `@query` si no viene en el path. */
function origenDe(s: ProjectSource): string {
  const entidad = "via" in s ? `${s.via}:` : "";
  return `${entidad}${s.param}${s.en && s.en !== "path" ? `@${s.en}` : ""}`;
}

export function describirSimple(regla: ReglaSimple): string {
  if (regla === "soloRol") return "soloRol";
  if ("proyecto" in regla) {
    return `proyecto(${origenDe(regla.proyecto)} → ${regla.membresias.join("|")})`;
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
    return `project(${origenDe(regla.proyecto)} → ${regla.membresias.join("|")})`;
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
      const conClave = capa.route.stack.some((s) => s.handle === idempotente);

      for (const metodo of Object.keys(capa.route.methods)) {
        const clave = `${metodo.toUpperCase()} ${path}`;
        rutas.set(clave, [...guardsDeRouter, ...propios]);
        if (conClave) idempotentes.add(clave);
      }
    }

    return { prefijo, guardsDeRouter, rutas, idempotentes };
  });
}

/** Una regla de D-088 de un endpoint del HttpApi, en la forma de los guards de Express. */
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

/** Las rutas que aceptan `Idempotency-Key`, en Express y en el HttpApi (SPEC-701 R3). */
export const rutasIdempotentes = (): string[] => [
  ...leerMontaje().flatMap((m) => [...m.idempotentes]),
  ...rutasDelHttpApi()
    .filter((r) => r.idempotente)
    .map((r) => `${r.metodo} ${r.path}`)
];

/**
 * Las rutas de Express y del HttpApi, juntas. Una ruta con dos dueños es un error, y también una de
 * Express que el HttpApi atendería por ella.
 */
export function rutasConGuards(
  montajes: Montaje[] = leerMontaje()
): Map<string, GuardDescriptor[]> {
  const todas = new Map<string, GuardDescriptor[]>();
  for (const { rutas } of montajes) {
    for (const [clave, guards] of rutas) todas.set(clave, guards);
  }
  const deExpress = [...todas.keys()];
  for (const [clave, { guards }] of leerHttpApi()) {
    if (todas.has(clave)) throw new Error(`${clave} está en el HttpApi y en Express`);
    todas.set(clave, guards);
  }
  // El HttpApi atiende antes que Express: un `/:id` suyo no puede tragarse un path de él.
  const atiende = atiendeElHttpApi();
  for (const clave of deExpress) {
    const [metodo = "", path = ""] = clave.split(" ");
    if (atiende(metodo, path.replaceAll(/:[^/]+/g, "x"))) {
      throw new Error(`${clave} lo atiende el HttpApi antes que Express`);
    }
  }
  return todas;
}

export function matrizViva(): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const [clave, guards] of rutasConGuards()) {
    salida[clave] = guards.map(describir).join(" + ") || "—";
  }
  return salida;
}

/**
 * La clase de agente que declara cada ruta montada (SPEC-701 R2): su anotación si es del HttpApi, la
 * de `CLASE_DE_AGENTE_EN_EXPRESS` si no. `undefined` es que no declara ninguna.
 */
export function clasesDeAgenteDeclaradas(
  montajes?: Montaje[]
): Map<string, ClaseDeAgente | undefined> {
  const httpApi = leerHttpApi();
  const clases = new Map<string, ClaseDeAgente | undefined>();
  for (const clave of rutasConGuards(montajes).keys()) {
    clases.set(clave, httpApi.get(clave)?.clase ?? CLASE_DE_AGENTE_EN_EXPRESS[clave]);
  }
  return clases;
}

/**
 * La clase y los roles de cada ruta montada, lo que el catálogo de tools necesita (SPEC-701 P2). Los
 * roles son los de su `authorize`; sin `authorize`, ninguno.
 */
export function rutasParaAgente(montajes?: Montaje[]): Map<string, RutaParaAgente> {
  const clases = clasesDeAgenteDeclaradas(montajes);
  const rutas = new Map<string, RutaParaAgente>();
  for (const [clave, guards] of rutasConGuards(montajes)) {
    const autoriza = guards.find((g) => g.kind === "authorize");
    rutas.set(clave, {
      clase: clases.get(clave) ?? "nunca",
      roles: autoriza ? autoriza.roles : []
    });
  }
  return rutas;
}

/** Fail-closed: una ruta sin clase, o que no existe, es `nunca`. */
export function claseDeAgente(clave: string, montajes?: Montaje[]): ClaseDeAgente {
  return clasesDeAgenteDeclaradas(montajes).get(clave) ?? "nunca";
}
