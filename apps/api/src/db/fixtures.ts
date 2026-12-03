import { estadoDelProyecto } from "@plataforma/shared";
import type { KyselyDb } from "../lib/kysely.js";
import { guardarCredencial, hashearPassword } from "../platform/credencial.js";
import { createId } from "./id.js";
import type { Database, MembershipRole, StageState, UserRole } from "./types.js";

export interface Personaje {
  email: string;
  password: string;
  fullName: string;
  role: UserRole;
  isActive?: boolean;
}

export async function sembrarUsuarios(
  db: KyselyDb<Database>,
  elenco: readonly Personaje[]
): Promise<Map<string, string>> {
  const ahora = new Date();
  const porEmail = new Map<string, string>();

  for (const personaje of elenco) {
    const passwordHash = await hashearPassword(personaje.password);

    const fila = await db
      .insertInto("User")
      .values({
        id: createId(),
        email: personaje.email,
        role: personaje.role,
        fullName: personaje.fullName,
        isActive: personaje.isActive ?? true,
        createdAt: ahora,
        updatedAt: ahora
      })
      .onConflict((oc) => oc.column("email").doUpdateSet({ email: personaje.email }))
      .returning("id")
      .executeTakeFirstOrThrow();

    await guardarCredencial(db, fila.id, passwordHash, ahora).execute();

    porEmail.set(personaje.email, fila.id);
  }

  return porEmail;
}

export interface ProyectoSemilla {
  slug: string;
  name: string;
  address?: string;
  city?: string;
  country?: string;
  totalUnits: number;
  offsetMs?: number;
  organizationId?: string;
}

export interface OrganizacionSemilla {
  slug: string;
  name: string;
  bio?: string;
  foundedYear?: number;
}

export async function sembrarOrganizacion(
  db: KyselyDb<Database>,
  organizacion: OrganizacionSemilla
): Promise<string> {
  const ahora = new Date();

  await db
    .insertInto("Organization")
    .values({
      id: createId(),
      name: organizacion.name,
      slug: organizacion.slug,
      bio: organizacion.bio ?? null,
      foundedYear: organizacion.foundedYear ?? null,
      createdAt: ahora,
      updatedAt: ahora
    })
    .onConflict((oc) => oc.column("slug").doNothing())
    .execute();

  const fila = await db
    .selectFrom("Organization")
    .select("id")
    .where("slug", "=", organizacion.slug)
    .executeTakeFirstOrThrow();

  return fila.id;
}

export async function sembrarProyecto(
  db: KyselyDb<Database>,
  proyecto: ProyectoSemilla
): Promise<string> {
  const ahora = new Date(Date.now() + (proyecto.offsetMs ?? 0));

  await db
    .insertInto("Project")
    .values({
      id: createId(),
      name: proyecto.name,
      slug: proyecto.slug,
      address: proyecto.address ?? null,
      city: proyecto.city ?? null,
      country: proyecto.country ?? null,
      totalUnits: proyecto.totalUnits,
      organizationId: proyecto.organizationId ?? null,
      status: estadoDelProyecto([]),
      createdAt: ahora,
      updatedAt: ahora
    })
    .onConflict((oc) => oc.column("slug").doNothing())
    .execute();

  const fila = await db
    .selectFrom("Project")
    .select("id")
    .where("slug", "=", proyecto.slug)
    .executeTakeFirstOrThrow();

  return fila.id;
}

export async function sembrarMembresias(
  db: KyselyDb<Database>,
  projectId: string,
  membresias: readonly { userId: string; membershipRole: MembershipRole }[]
): Promise<void> {
  if (membresias.length === 0) return;

  await db
    .insertInto("ProjectMember")
    .values(
      membresias.map((m) => ({
        id: createId(),
        userId: m.userId,
        projectId,
        membershipRole: m.membershipRole,
        createdAt: new Date()
      }))
    )
    .onConflict((oc) => oc.columns(["userId", "projectId", "membershipRole"]).doNothing())
    .execute();
}

export async function sembrarStages(
  db: KyselyDb<Database>,
  projectId: string,
  stages: readonly {
    name: string;
    sequenceOrder: number;
    state: StageState;
  }[]
): Promise<void> {
  const ahora = new Date();

  for (const stage of stages) {
    await db
      .insertInto("Stage")
      .values({
        id: createId(),
        projectId,
        name: stage.name,
        sequenceOrder: stage.sequenceOrder,
        state: stage.state,
        certifiedAt: stage.state === "Completed" ? ahora : null,
        validationCritical: true,
        createdAt: ahora,
        updatedAt: ahora
      })
      .onConflict((oc) => oc.columns(["projectId", "sequenceOrder"]).doNothing())
      .execute();
  }
}

export async function sembrarUnidadVendida(
  db: KyselyDb<Database>,
  input: {
    projectId: string;
    investorId: string;
    unitReference: string;
    floor: number;
    sizeM2: number;
    priceMinorUnits: number;
    currency: string;
  }
): Promise<{ unitId: string; contractId: string }> {
  const ahora = new Date();

  await db
    .insertInto("Unit")
    .values({
      id: createId(),
      projectId: input.projectId,
      unitReference: input.unitReference,
      status: "sold",
      floor: input.floor,
      sizeM2: input.sizeM2,
      priceMinorUnits: input.priceMinorUnits,
      currency: input.currency,
      investorId: input.investorId,
      createdAt: ahora,
      updatedAt: ahora
    })
    .onConflict((oc) => oc.columns(["projectId", "unitReference"]).doNothing())
    .execute();

  const unidad = await db
    .selectFrom("Unit")
    .select("id")
    .where("projectId", "=", input.projectId)
    .where("unitReference", "=", input.unitReference)
    .executeTakeFirstOrThrow();

  await db
    .insertInto("Contract")
    .values({
      id: createId(),
      unitId: unidad.id,
      investorId: input.investorId,
      totalMinorUnits: input.priceMinorUnits,
      currency: input.currency,
      signedAt: ahora,
      createdAt: ahora
    })
    .onConflict((oc) => oc.column("unitId").doNothing())
    .execute();

  const contrato = await db
    .selectFrom("Contract")
    .select("id")
    .where("unitId", "=", unidad.id)
    .executeTakeFirstOrThrow();

  // Como al aceptar la invitación: el dossier nace con la venta.
  await db
    .insertInto("Dossier")
    .values({
      id: createId(),
      unitId: unidad.id,
      masterHash: "",
      compiledAt: ahora,
      status: "compiled"
    })
    .onConflict((oc) => oc.column("unitId").doNothing())
    .execute();

  return { unitId: unidad.id, contractId: contrato.id };
}

/**
 * Una encuesta NPS sin responder, con un token conocido: la que el e2e responde de punta a punta.
 * Sembrar de nuevo la vuelve a dejar sin responder.
 */
export async function sembrarEncuestaPendiente(
  db: KyselyDb<Database>,
  input: { investorId: string; projectId: string; token: string }
): Promise<void> {
  const sinResponder = { token: input.token, score: null, comment: null, respondedAt: null };
  await db
    .insertInto("NpsSurvey")
    .values({
      id: createId(),
      investorId: input.investorId,
      projectId: input.projectId,
      triggerEventType: "FIRST_RELEASE",
      sentAt: new Date(),
      ...sinResponder
    })
    .onConflict((oc) =>
      oc.columns(["investorId", "projectId", "triggerEventType"]).doUpdateSet(sinResponder)
    )
    .execute();
}
