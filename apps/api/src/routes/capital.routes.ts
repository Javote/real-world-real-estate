import {
  capitalByProjectSchema,
  capitalMonthlyPointSchema,
  capitalSummarySchema,
  type InvestorDirectoryEntry,
  investorDirectoryEntrySchema
} from "@plataforma/shared";
import { Router } from "express";
import { z } from "zod";
import { agrupar, en } from "../lib/arrays.js";
import { db, type IdsDeProyectos } from "../lib/db.js";
import { conUsuario, delegarAOrpc, OpenAPIHandler, orpc } from "../lib/orpc.js";
import { authenticate, authorize } from "../middlewares/auth.js";
import { proyectosDe } from "./_shared.js";

const PREFIJO_ABSOLUTO = "/api/v1/developer";

const router = Router();

router.use(authenticate);

function monedaUnica(valores: (string | null)[]): string | null {
  const distintas = new Set(valores.filter((v): v is string => v !== null));
  return distintas.size === 1 ? en([...distintas], 0) : null;
}

const contratosDe = (ids: IdsDeProyectos) =>
  db
    .selectFrom("Contract")
    .innerJoin("Unit", "Unit.id", "Contract.unitId")
    .select([
      "Contract.totalMinorUnits as totalMinorUnits",
      "Contract.currency as currency",
      "Contract.investorId as investorId",
      "Contract.createdAt as createdAt",
      "Unit.projectId as projectId"
    ])
    .where("Unit.projectId", "in", ids)
    .execute();

const liberacionesDe = (ids: IdsDeProyectos) =>
  db
    .selectFrom("PaymentAttestation")
    .innerJoin("Contract", "Contract.id", "PaymentAttestation.contractId")
    .innerJoin("Unit", "Unit.id", "Contract.unitId")
    .select([
      "PaymentAttestation.amountMinorUnits as amountMinorUnits",
      "PaymentAttestation.releasedAt as releasedAt",
      "Unit.projectId as projectId"
    ])
    .where("Unit.projectId", "in", ids)
    .execute();

const total = <T>(filas: readonly T[], monto: (fila: T) => number) =>
  filas.reduce((acc, fila) => acc + monto(fila), 0);

function mesUtc(fecha: Date | number): string {
  const d = new Date(fecha);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const summaryProcedure = orpc
  .route({ method: "GET", path: "/capital/summary" })
  .output(capitalSummarySchema)
  .handler(async ({ context }) => {
    const ids = proyectosDe(context.user, ["developer"]);
    const [contratos, releases] = await Promise.all([contratosDe(ids), liberacionesDe(ids)]);

    const raised = total(contratos, (c) => c.totalMinorUnits);
    const released = total(releases, (r) => r.amountMinorUnits);

    return {
      raisedMinorUnits: raised,
      releasedMinorUnits: released,
      pendingMinorUnits: Math.max(raised - released, 0),
      contracts: contratos.length,
      currency: monedaUnica(contratos.map((c) => c.currency))
    };
  });
const summaryHandler = new OpenAPIHandler({ summaryProcedure });

router.get(
  "/capital/summary",
  authorize({ roles: ["admin", "developer"], acceso: { scopeEnQuery: "projectScope(developer)" } }),
  delegarAOrpc(summaryHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const monthlyProcedure = orpc
  .route({ method: "GET", path: "/capital/monthly" })
  .output(z.array(capitalMonthlyPointSchema))
  .handler(async ({ context }) => {
    const ids = proyectosDe(context.user, ["developer"]);
    const [contratos, releases] = await Promise.all([contratosDe(ids), liberacionesDe(ids)]);

    const porMes = new Map<string, z.infer<typeof capitalMonthlyPointSchema>>();
    const acumular = (mes: string) =>
      porMes.get(mes) ?? { month: mes, raisedMinorUnits: 0, releasedMinorUnits: 0 };

    for (const c of contratos) {
      const mes = mesUtc(c.createdAt);
      const punto = acumular(mes);
      punto.raisedMinorUnits += c.totalMinorUnits;
      porMes.set(mes, punto);
    }
    for (const r of releases) {
      const mes = mesUtc(r.releasedAt);
      const punto = acumular(mes);
      punto.releasedMinorUnits += r.amountMinorUnits;
      porMes.set(mes, punto);
    }

    return [...porMes.values()].sort((a, b) => a.month.localeCompare(b.month));
  });
const monthlyHandler = new OpenAPIHandler({ monthlyProcedure });

router.get(
  "/capital/monthly",
  authorize({ roles: ["admin", "developer"], acceso: { scopeEnQuery: "projectScope(developer)" } }),
  delegarAOrpc(monthlyHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const byProjectProcedure = orpc
  .route({ method: "GET", path: "/capital/by-project" })
  .output(z.array(capitalByProjectSchema))
  .handler(async ({ context }) => {
    const ids = proyectosDe(context.user, ["developer"]);
    const [proyectos, unidades, contratos, releases] = await Promise.all([
      db
        .selectFrom("Project")
        .select(["id", "name"])
        .where("id", "in", ids)
        .orderBy("id")
        .execute(),
      db
        .selectFrom("Unit")
        .select(["projectId", "investorId"])
        .where("projectId", "in", ids)
        .execute(),
      contratosDe(ids),
      liberacionesDe(ids)
    ]);
    const unidadesDe = agrupar(unidades, (u) => u.projectId);
    const contratosDelProyecto = agrupar(contratos, (c) => c.projectId);
    const releasesDe = agrupar(releases, (r) => r.projectId);

    return proyectos.map((p) => {
      const suyos = contratosDelProyecto.get(p.id) ?? [];
      const suyas = unidadesDe.get(p.id) ?? [];

      return {
        projectId: p.id,
        projectName: p.name,
        raisedMinorUnits: total(suyos, (c) => c.totalMinorUnits),
        releasedMinorUnits: total(releasesDe.get(p.id) ?? [], (r) => r.amountMinorUnits),
        unitsSold: suyas.filter((u) => u.investorId !== null).length,
        totalUnits: suyas.length,
        investors: new Set(suyos.map((c) => c.investorId)).size,
        currency: monedaUnica(suyos.map((c) => c.currency))
      };
    });
  });
const byProjectHandler = new OpenAPIHandler({ byProjectProcedure });

router.get(
  "/capital/by-project",
  authorize({ roles: ["admin", "developer"], acceso: { scopeEnQuery: "projectScope(developer)" } }),
  delegarAOrpc(byProjectHandler, PREFIJO_ABSOLUTO, conUsuario)
);

const investorsProcedure = orpc
  .route({ method: "GET", path: "/investors" })
  .output(z.array(investorDirectoryEntrySchema))
  .handler(async ({ context }) => {
    const filas = await db
      .selectFrom("Contract")
      .innerJoin("Unit", "Unit.id", "Contract.unitId")
      .innerJoin("Project", "Project.id", "Unit.projectId")
      .innerJoin("User", "User.id", "Contract.investorId")
      .select([
        "User.id as id",
        "User.fullName as fullName",
        "User.email as email",
        "Contract.totalMinorUnits as totalMinorUnits",
        "Contract.currency as currency",
        "Project.name as projectName"
      ])
      .where("Unit.projectId", "in", proyectosDe(context.user, ["developer"]))
      .execute();

    const porInvestor = new Map<string, InvestorDirectoryEntry & { monedas: (string | null)[] }>();

    for (const fila of filas) {
      const actual = porInvestor.get(fila.id) ?? {
        id: fila.id,
        fullName: fila.fullName,
        email: fila.email,
        units: 0,
        investedMinorUnits: 0,
        currency: null,
        projects: [],
        monedas: []
      };

      actual.units += 1;
      actual.investedMinorUnits += fila.totalMinorUnits;
      actual.monedas.push(fila.currency);
      if (!actual.projects.includes(fila.projectName)) actual.projects.push(fila.projectName);

      porInvestor.set(fila.id, actual);
    }

    return [...porInvestor.values()].map(({ monedas, ...entrada }) => ({
      ...entrada,
      currency: monedaUnica(monedas)
    }));
  });
const investorsHandler = new OpenAPIHandler({ investorsProcedure });

router.get(
  "/investors",
  authorize({ roles: ["admin", "developer"], acceso: { scopeEnQuery: "projectScope(developer)" } }),
  delegarAOrpc(investorsHandler, PREFIJO_ABSOLUTO, conUsuario)
);

export const capitalOrpcRouter = {
  summaryProcedure,
  monthlyProcedure,
  byProjectProcedure,
  investorsProcedure
};

export default router;
