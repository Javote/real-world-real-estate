import type { AuditEntityType } from "@plataforma/shared";
import type {
  EntidadConProyecto,
  OwnerSource,
  ProjectSource,
  ReglaDeAcceso,
  ReglaDeAutorizacion,
  ReglaSimple
} from "@plataforma/shared/contract";
import type { NextFunction, Request, Response } from "express";
import type { Database, MembershipRole, UserRole } from "../db/types.js";
import { db } from "../lib/db.js";
import {
  type ExpressionBuilder,
  type ExpressionWrapper,
  type SqlBool,
  sql
} from "../lib/kysely.js";
import {
  alcancePermite,
  claseDeRutaExpress,
  FUERA_DEL_ALCANCE,
  PREFIJO_DE_TOKEN
} from "../platform/agente.js";
import { auth } from "../platform/better-auth.js";
import { conAgente, type TokenDeAgente } from "../platform/canal.js";
import { rolPermite, verificarToken } from "../platform/tokens-de-agente.js";

export type Usuario = { id: string; email: string; role: UserRole };

declare global {
  namespace Express {
    interface Request {
      user?: Usuario;
      sesion?: Sesion;
    }
  }
}

export const GUARD = Symbol.for("propnexus.guard");

export type GuardDescriptor =
  | { kind: "authenticate" }
  | { kind: "authorize"; roles: UserRole[]; acceso: ReglaDeAcceso };

function marcar<T extends object>(fn: T, guard: GuardDescriptor): T {
  return Object.defineProperty(fn, GUARD, { value: guard, enumerable: false }) as T;
}

export function leerGuard(fn: unknown): GuardDescriptor | null {
  if (typeof fn !== "function") return null;
  return (fn as unknown as Record<symbol, GuardDescriptor | undefined>)[GUARD] ?? null;
}

/** Con `agente`, la sesión es la de un token de agente: su alcance acota las rutas (SPEC-701 R5). */
export type Sesion = { usuario: Usuario; agente?: TokenDeAgente };

type Rechazo = { rechazo: "Missing or invalid token" | "Invalid token" | "User not active" };

// Un token de agente no es una sesión de Better Auth: es una clave de `apiKey` con dueño y alcance. El
// rol se mira de nuevo en cada pedido: si el de hoy ya no admite ese alcance, el token no entra.
async function sesionDeAgente(clave: string): Promise<Sesion | Rechazo> {
  try {
    const token = await verificarToken(clave);
    if (!token) return { rechazo: "Invalid token" };

    const usuario = await db
      .selectFrom("User")
      .select(["id", "email", "role", "isActive"])
      .where("id", "=", token.userId)
      .executeTakeFirst();
    if (!usuario?.isActive) return { rechazo: "User not active" };
    if (!rolPermite(usuario.role, token.alcance)) return { rechazo: "Invalid token" };

    const { tokenId, nombre, alcance } = token;
    return {
      usuario: { id: usuario.id, email: usuario.email, role: usuario.role },
      agente: { tokenId, nombre, alcance }
    };
  } catch {
    return { rechazo: "Invalid token" };
  }
}

// La única costura de auth. La sesión la lee Better Auth de la base con el token firmado del header
// (`bearer` con `requireSignature`), y con ella el usuario de ahora: su rol y su `isActive`. Nunca
// rechaza: si la base falla es "Invalid token", como cuando el usuario se leía aparte.
export async function sesionDesde(authHeader: string | undefined): Promise<Sesion | Rechazo> {
  if (!authHeader?.startsWith("Bearer ")) return { rechazo: "Missing or invalid token" };

  const credencial = authHeader.slice("Bearer ".length);
  if (credencial.startsWith(PREFIJO_DE_TOKEN)) return sesionDeAgente(credencial);

  let leida: Awaited<ReturnType<typeof auth.api.getSession>>;
  try {
    leida = await auth.api.getSession({ headers: new Headers({ authorization: authHeader }) });
  } catch {
    return { rechazo: "Invalid token" };
  }

  if (!leida) return { rechazo: "Invalid token" };
  if (!leida.user.isActive) return { rechazo: "User not active" };

  return {
    usuario: { id: leida.user.id, email: leida.user.email, role: leida.user.role as UserRole }
  };
}

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  // Una ruta anidada pasa por el `authenticate` de cada router: la sesión se lee una vez por request.
  if (req.sesion) return next();

  const sesion = await sesionDesde(req.headers.authorization);
  if ("rechazo" in sesion) return res.status(401).json({ message: sesion.rechazo });

  req.sesion = sesion;
  conAgente(sesion.agente, next);
}

Object.defineProperty(authenticate, GUARD, {
  value: { kind: "authenticate" } satisfies GuardDescriptor,
  enumerable: false
});

// Literal y no `Object.values` del enum: una membresía nueva no tiene que leer todo sin que nadie lo decida.
const ALL_MEMBERSHIPS = {
  developer: true,
  buyer: true,
  verifier: true
} satisfies Record<MembershipRole, true>;

export const ANY_MEMBERSHIP = Object.keys(ALL_MEMBERSHIPS) as MembershipRole[];

const TODOS_LOS_ROLES = {
  admin: true,
  developer: true,
  buyer: true,
  verifier: true,
  notary: true
} satisfies Record<UserRole, true>;

export const CUALQUIER_ROL = Object.keys(TODOS_LOS_ROLES) as UserRole[];

export async function canAccessProject(
  userId: string,
  role: UserRole,
  projectId: string,
  allowedMemberships: MembershipRole[]
) {
  const project = await db
    .selectFrom("Project")
    .select("id")
    .where("id", "=", projectId)
    .where((eb) => projectScope(eb, role, userId, allowedMemberships))
    .executeTakeFirst();

  return project !== undefined;
}

// Una sola consulta: de qué proyecto es la entidad y si el usuario puede entrar. Sin fila, la
// entidad no existe (404); con fila y `permitido` en falso, 403.
async function accesoPorEntidad(
  via: EntidadConProyecto,
  key: string,
  user: Usuario,
  allowedMemberships: MembershipRole[]
): Promise<{ permitido: boolean; proyectoId: string | null } | undefined> {
  const permitido = (eb: ExpressionBuilder<Database, "Project">) =>
    eb
      .and([
        eb("Project.id", "is not", null),
        projectScope(eb, user.role, user.id, allowedMemberships)
      ])
      .as("permitido");

  const fila =
    via === "Contract"
      ? await db
          .selectFrom("Contract")
          .innerJoin("Unit", "Unit.id", "Contract.unitId")
          .leftJoin("Project", "Project.id", "Unit.projectId")
          .select((eb) => [permitido(eb), "Project.id as proyectoId"])
          .where("Contract.id", "=", key)
          .executeTakeFirst()
      : await db
          .selectFrom(via)
          .leftJoin("Project", "Project.id", `${via}.projectId`)
          .select((eb) => [permitido(eb), "Project.id as proyectoId"])
          .where(`${via}.id`, "=", key)
          .executeTakeFirst();

  return fila && { permitido: Boolean(fila.permitido), proyectoId: fila.proyectoId };
}

// Si la regla pasó por un proyecto, cuál: el procedimiento oRPC lo recibe en el contexto.
export type Veredicto =
  | { ok: true; proyectoId?: string }
  | { ok: false; status: 400 | 403 | 404 | 500; message: string };

/** De dónde lee la regla sus params: de `req` en Express, del `input` crudo en oRPC. */
export type LectorDeParam = (param: string, en: "path" | "body") => string | Veredicto;

const PASA: Veredicto = { ok: true };
const PROHIBIDO: Veredicto = { ok: false, status: 403, message: "Forbidden" };

export const paramsDeRequest =
  (req: Request): LectorDeParam =>
  (param, en) => {
    if (en === "body") {
      const valor = (req.body as Record<string, unknown> | undefined)?.[param];
      if (typeof valor !== "string" || !valor) {
        return {
          ok: false,
          status: 400,
          message: `Missing or invalid "${param}"`
        };
      }
      return valor;
    }

    const key = req.params[param];
    if (typeof key !== "string" || !key) {
      return {
        ok: false,
        status: 500,
        message: `Route misconfiguration: param "${param}" must be a single path value`
      };
    }
    return key;
  };

async function evaluarProyecto(
  user: Usuario,
  leer: LectorDeParam,
  source: ProjectSource,
  allowedMemberships: MembershipRole[]
): Promise<Veredicto> {
  const key = leer(source.param, "via" in source ? (source.en ?? "path") : "path");
  if (typeof key !== "string") return key;

  if ("via" in source) {
    const acceso = await accesoPorEntidad(source.via, key, user, allowedMemberships);

    if (!acceso) {
      return { ok: false, status: 404, message: `${source.nombre ?? source.via} not found` };
    }

    // Permitido implica proyecto: `permitido` exige `Project.id is not null`.
    return acceso.permitido ? { ok: true, proyectoId: acceso.proyectoId as string } : PROHIBIDO;
  }

  const allowed = await canAccessProject(user.id, user.role, key, allowedMemberships);
  return allowed ? { ok: true, proyectoId: key } : PROHIBIDO;
}

const NOMBRE_DE_ENTIDAD: Record<OwnerSource["via"], string> = {
  Unit: "Unit",
  Invitation: "Invitation",
  CertifierInvitation: "Invitation",
  ContractOfUnit: "Contract",
  Contract: "Contract"
};

async function cargarDueño(
  source: OwnerSource,
  key: string
): Promise<{ dueño: string | null; contra: "id" | "email" } | null> {
  if (source.via === "Unit") {
    const fila = await db
      .selectFrom("Unit")
      .select("investorId")
      .where("id", "=", key)
      .executeTakeFirst();
    return fila ? { dueño: fila.investorId, contra: "id" } : null;
  }

  if (source.via === "Invitation") {
    const fila = await db
      .selectFrom("Invitation")
      .select("investorEmail")
      .where("id", "=", key)
      .executeTakeFirst();
    return fila ? { dueño: fila.investorEmail, contra: "email" } : null;
  }

  if (source.via === "CertifierInvitation") {
    const fila = await db
      .selectFrom("CertifierInvitation")
      .select("certifierId")
      .where("id", "=", key)
      .executeTakeFirst();
    return fila ? { dueño: fila.certifierId, contra: "id" } : null;
  }

  const fila = await db
    .selectFrom("Contract")
    .select("investorId")
    .where(source.via === "Contract" ? "id" : "unitId", "=", key)
    .executeTakeFirst();
  return fila ? { dueño: fila.investorId, contra: "id" } : null;
}

async function evaluarDueño(
  user: Usuario,
  leer: LectorDeParam,
  source: OwnerSource
): Promise<Veredicto> {
  const key = leer(source.param, "path");
  if (typeof key !== "string") return key;

  const fila = await cargarDueño(source, key);

  if (!fila) {
    return { ok: false, status: 404, message: `${NOMBRE_DE_ENTIDAD[source.via]} not found` };
  }

  if (user.role === "admin") return PASA;

  return fila.dueño !== null && fila.dueño === user[fila.contra] ? PASA : PROHIBIDO;
}

async function evaluarSimple(
  user: Usuario,
  leer: LectorDeParam,
  regla: ReglaSimple
): Promise<Veredicto> {
  if (regla === "soloRol") return PASA;

  if ("scopeEnQuery" in regla) return PASA;

  if ("proyecto" in regla) return evaluarProyecto(user, leer, regla.proyecto, regla.membresias);
  return evaluarDueño(user, leer, regla.dueño);
}

async function evaluarRegla(
  user: Usuario,
  leer: LectorDeParam,
  regla: ReglaDeAcceso
): Promise<Veredicto> {
  if (typeof regla === "string" || !("alguna" in regla)) {
    return evaluarSimple(user, leer, regla);
  }

  const veredictos = await Promise.all(regla.alguna.map((rama) => evaluarSimple(user, leer, rama)));

  const roto = veredictos.find((v) => !v.ok && (v.status === 500 || v.status === 400));
  if (roto) return roto;

  const permitido = veredictos.find((v) => v.ok);
  if (permitido) return permitido;

  // `alguna` exige dos ramas como mínimo (el tipo lo obliga): `veredictos[0]` siempre existe.
  return veredictos.find((v) => !v.ok && v.status === 403) ?? veredictos[0]!;
}

function veredictoPara(
  user: Usuario,
  leer: LectorDeParam,
  regla: ReglaDeAutorizacion
): Promise<Veredicto> {
  if (!regla.roles.includes(user.role)) return Promise.resolve(PROHIBIDO);
  return evaluarRegla(user, leer, regla.acceso);
}

/** La regla, con el usuario que leyó la sesión. Lo usan `authorize` y `guardOrpc`. */
export async function autorizar(
  sesion: Sesion,
  leer: LectorDeParam,
  regla: ReglaDeAutorizacion
): Promise<{ usuario: Usuario; veredicto: Veredicto }> {
  return { usuario: sesion.usuario, veredicto: await veredictoPara(sesion.usuario, leer, regla) };
}

export function authorize(regla: ReglaDeAutorizacion) {
  return marcar(
    async (req: Request, res: Response, next: NextFunction) => {
      const agente = req.sesion?.agente;
      if (agente && !alcancePermite(agente.alcance, claseDeRutaExpress(req))) {
        return res.status(403).json({ message: FUERA_DEL_ALCANCE });
      }

      const leer = paramsDeRequest(req);
      let veredicto: Veredicto;

      if (req.user) {
        veredicto = await veredictoPara(req.user, leer, regla);
      } else if (req.sesion) {
        const resultado = await autorizar(req.sesion, leer, regla);
        req.user = resultado.usuario;
        veredicto = resultado.veredicto;
      } else {
        return res.status(401).json({ message: "Unauthorized" });
      }

      if (!veredicto.ok) {
        return res.status(veredicto.status).json({ message: veredicto.message });
      }

      return next();
    },
    { kind: "authorize", roles: regla.roles, acceso: regla.acceso }
  );
}

export function projectScope(
  eb: ExpressionBuilder<Database, "Project">,
  role: UserRole,
  userId: string,
  allowedMemberships: MembershipRole[]
): ExpressionWrapper<Database, "Project", SqlBool> {
  if (role === "admin") return eb(sql.lit(1), "=", sql.lit(1));

  if (allowedMemberships.length === 0) return eb(sql.lit(1), "=", sql.lit(0));

  return eb.exists(
    eb
      .selectFrom("ProjectMember")
      .select(sql.lit(1).as("one"))
      .whereRef("ProjectMember.projectId", "=", "Project.id")
      .where("ProjectMember.userId", "=", userId)
      .where("ProjectMember.membershipRole", "in", allowedMemberships)
  );
}

type AuditEntityScope = (
  eb: ExpressionBuilder<Database, "AuditLog">,
  misProyectos: ReturnType<ExpressionBuilder<Database, "AuditLog">["selectFrom"]>
) => ExpressionWrapper<Database, "AuditLog", SqlBool>;

function viaProyecto(
  tabla:
    | "Stage"
    | "Evidence"
    | "Invitation"
    | "CertifierInvitation"
    | "Unit"
    | "ProjectMember"
    | "Dispute"
    | "NpsSurvey"
): AuditEntityScope {
  return (eb, misProyectos) =>
    eb.and([
      eb("AuditLog.entityType", "=", tabla),
      eb.exists(
        eb
          .selectFrom(tabla)
          .select(sql.lit(1).as("one"))
          .whereRef(`${tabla}.id`, "=", "AuditLog.entityId")
          .where(`${tabla}.projectId`, "in", misProyectos)
      )
    ]);
}

const AUDIT_ENTITY_SCOPES = {
  Project: (eb, misProyectos) =>
    eb.and([
      eb("AuditLog.entityType", "=", "Project"),
      eb("AuditLog.entityId", "in", misProyectos)
    ]),
  Stage: viaProyecto("Stage"),
  Evidence: viaProyecto("Evidence"),
  Invitation: viaProyecto("Invitation"),
  CertifierInvitation: viaProyecto("CertifierInvitation"),
  Unit: viaProyecto("Unit"),
  ProjectMember: viaProyecto("ProjectMember"),
  Dispute: viaProyecto("Dispute"),
  NpsSurvey: viaProyecto("NpsSurvey"),
  Dossier: (eb, misProyectos) =>
    eb.and([
      eb("AuditLog.entityType", "=", "Dossier"),
      eb.exists(
        eb
          .selectFrom("Dossier")
          .innerJoin("Unit", "Unit.id", "Dossier.unitId")
          .select(sql.lit(1).as("one"))
          .whereRef("Dossier.id", "=", "AuditLog.entityId")
          .where("Unit.projectId", "in", misProyectos)
      )
    ]),
  PaymentAttestation: (eb, misProyectos) =>
    eb.and([
      eb("AuditLog.entityType", "=", "PaymentAttestation"),
      eb.exists(
        eb
          .selectFrom("PaymentAttestation")
          .innerJoin("Contract", "Contract.id", "PaymentAttestation.contractId")
          .innerJoin("Unit", "Unit.id", "Contract.unitId")
          .select(sql.lit(1).as("one"))
          .whereRef("PaymentAttestation.id", "=", "AuditLog.entityId")
          .where("Unit.projectId", "in", misProyectos)
      )
    ])
} satisfies Record<Exclude<AuditEntityType, "User">, AuditEntityScope>;

export function auditScope(
  eb: ExpressionBuilder<Database, "AuditLog">,
  role: UserRole,
  userId: string,
  allowedMemberships: MembershipRole[]
): ExpressionWrapper<Database, "AuditLog", SqlBool> {
  if (role === "admin") return eb(sql.lit(1), "=", sql.lit(1));

  const misProyectos = eb
    .selectFrom("Project")
    .select("Project.id")
    .where((e) => projectScope(e, role, userId, allowedMemberships));

  return eb.or(Object.values(AUDIT_ENTITY_SCOPES).map((scope) => scope(eb, misProyectos)));
}

export type {
  OwnerSource,
  ProjectSource,
  ReglaDeAcceso,
  ReglaDeAutorizacion,
  ReglaSimple
} from "@plataforma/shared/contract";
