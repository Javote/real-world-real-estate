import { CLASES_DE_AGENTE } from "@plataforma/shared/contract";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../src/lib/db.js";
import {
  claseDeAgente,
  clasesDeAgenteDeclaradas,
  leerRouterOrpc,
  rutasConGuards
} from "../src/lib/route-inventory.js";
import { CLASE_DE_AGENTE_EN_EXPRESS } from "../src/platform/agente.js";
import { routerRaiz } from "../src/platform/router.js";

afterAll(async () => {
  await db.destroy();
});

const declaradas = clasesDeAgenteDeclaradas();
const conClase = [...declaradas.entries()].map(([clave, clase]) => ({ clave, clase }));

describe("la clase de agente de cada ruta (SPEC-701 R2)", () => {
  it("toda ruta montada declara una — sumar una ruta obliga a decidir qué puede hacer un agente", () => {
    const sinClase = conClase.filter(({ clase }) => clase === undefined).map(({ clave }) => clave);
    expect(sinClase).toEqual([]);
  });

  it("el literal de Express no nombra rutas que no existen ni que ya declaran su clase en la meta", () => {
    const deExpress = new Set(
      [...rutasConGuards().keys()].filter((clave) => !leerRouterOrpc(routerRaiz).has(clave))
    );
    const sobrantes = Object.keys(CLASE_DE_AGENTE_EN_EXPRESS).filter((c) => !deExpress.has(c));
    expect(sobrantes).toEqual([]);
  });

  it("toda clase es una de las cuatro", () => {
    const raras = conClase.filter(({ clase }) => !CLASES_DE_AGENTE.includes(clase as never));
    expect(raras).toEqual([]);
  });

  it("un GET es lectura o nunca, y lo que muta nunca es lectura", () => {
    const mal = conClase
      .filter(({ clave, clase }) =>
        clave.startsWith("GET ") ? clase === "libre" || clase === "ancla" : clase === "lectura"
      )
      .map(({ clave }) => clave);
    expect(mal).toEqual([]);
  });

  it("todo DELETE, todo lo exclusivo del admin y todo lo que no pide sesión es nunca", () => {
    const guards = rutasConGuards();
    const expuestas = conClase
      .filter(({ clave }) => {
        const autoriza = guards.get(clave)?.find((g) => g.kind === "authorize");
        const soloAdmin =
          autoriza?.kind === "authorize" &&
          autoriza.roles.length === 1 &&
          autoriza.roles[0] === "admin";
        return clave.startsWith("DELETE ") || soloAdmin || autoriza === undefined;
      })
      .filter(({ clase }) => clase !== "nunca")
      .map(({ clave }) => clave);
    expect(expuestas).toEqual([]);
  });

  it("lo que atestigua, consiente o declara una autoridad es nunca (D-026)", () => {
    const atestiguan = [
      "POST /api/v1/notary/dossiers/:id/sign",
      "POST /api/v1/notary/dossiers/:id/reject",
      "POST /api/v1/certifier/stages/:id/certify",
      "POST /api/v1/certifier/stages/:id/observe",
      "POST /api/v1/investor/invitations/:id/accept",
      "POST /api/v1/investor/invitations/:id/decline",
      "POST /api/v1/certifier/invitations/:id/accept",
      "POST /api/v1/certifier/invitations/:id/decline",
      "PATCH /api/v1/evidence/:id"
    ];
    expect(atestiguan.map((clave) => [clave, claseDeAgente(clave)])).toEqual(
      atestiguan.map((clave) => [clave, "nunca"])
    );
  });

  it("lo que ancla es exactamente esto", () => {
    const anclan = conClase.filter(({ clase }) => clase === "ancla").map(({ clave }) => clave);
    expect(anclan.sort()).toEqual([
      "PATCH /api/v1/stages/:id/state",
      "POST /api/v1/developer/contracts/:id/releases/:stageNum",
      "POST /api/v1/developer/documents",
      "POST /api/v1/developer/projects",
      "POST /api/v1/developer/projects/:id/stages/:stageId/evidence"
    ]);
  });

  it("la clase de la meta gana sobre la ausencia en el literal", () => {
    expect(claseDeAgente("PATCH /api/v1/notifications/:id/read")).toBe("libre");
    expect(claseDeAgente("GET /api/v1/disputes")).toBe("lectura");
  });

  it("es fail-closed: una ruta que no existe, o un procedimiento sin clase, es nunca", () => {
    expect(claseDeAgente("POST /api/v1/no-existe")).toBe("nunca");

    const sinClase = {
      "~orpc": {
        route: { method: "POST", path: "/sin-clase" },
        meta: { guard: { roles: ["developer"], acceso: "soloRol" } },
        handler: () => undefined
      }
    };
    expect(claseDeAgente("POST /api/v1/sin-clase", { sinClase })).toBe("nunca");
    expect(clasesDeAgenteDeclaradas({ sinClase }).get("POST /api/v1/sin-clase")).toBeUndefined();
  });
});
