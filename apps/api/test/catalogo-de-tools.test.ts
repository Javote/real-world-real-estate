import { userRoleSchema } from "@plataforma/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "../scripts/generate-openapi.js";
import { db } from "../src/lib/db.js";
import { rutasParaAgente } from "../src/lib/route-inventory.js";
import {
  ANOTACIONES_POR_CLASE,
  catalogoDeTools,
  type DocumentoOpenApi,
  nombreDeTool,
  resultadoDeTool,
  type ToolDelCatalogo
} from "../src/platform/catalogo-de-tools.js";

afterAll(async () => {
  await db.destroy();
});

let catalogo: ToolDelCatalogo[];
const rutas = rutasParaAgente();

beforeAll(async () => {
  const documento = (await buildOpenApiDocument()) as unknown as DocumentoOpenApi;
  catalogo = catalogoDeTools(documento, rutas);
});

const clave = (t: ToolDelCatalogo) => `${t.metodo} ${t.path.replace(/\{(\w+)\}/g, ":$1")}`;
const porNombre = (nombre: string) => catalogo.find((t) => t.nombre === nombre);

describe("el catálogo de tools (SPEC-701 P2)", () => {
  it("es exactamente esta lista: renombrar, sumar o sacar una tool es decidirlo acá", () => {
    expect(catalogo.map((t) => t.nombre)).toEqual([
      "get_auth_me",
      "get_certifier_assignments",
      "get_certifier_certificates",
      "get_certifier_invitations",
      "get_certifier_kpis",
      "get_certifier_stages_by_id",
      "get_contracts_by_contract_id_releases",
      "get_developer_audit_log",
      "get_developer_capital_by_project",
      "get_developer_capital_monthly",
      "get_developer_capital_summary",
      "get_developer_documents",
      "get_developer_geocode",
      "get_developer_investors",
      "get_developer_kpis",
      "get_developer_progress",
      "get_developer_projects",
      "get_developer_projects_by_id",
      "get_developer_projects_by_id_contracts",
      "get_developer_projects_by_id_units",
      "get_developer_units",
      "get_disputes",
      "get_evidence_by_bundle_id_files",
      "get_evidence_by_bundle_id_proof_by_file_hash",
      "get_evidence_by_id",
      "get_investor_contracts_by_unit_id",
      "get_investor_favorites",
      "get_investor_invitations_by_id",
      "get_investor_notifications",
      "get_investor_units",
      "get_investor_units_by_id",
      "get_investor_units_by_id_dossier",
      "get_investor_units_by_id_news",
      "get_notary_dossiers_by_id",
      "get_notary_dossiers_pending",
      "get_notary_kpis",
      "get_notary_signatures",
      "get_notifications_unread_count",
      "get_profile",
      "get_projects",
      "get_projects_by_id",
      "get_projects_by_id_building_schematic",
      "get_projects_by_id_developer",
      "get_projects_by_id_documents",
      "get_projects_by_id_members",
      "get_projects_by_id_stages",
      "get_projects_by_id_stages_by_stage_id",
      "get_stages_by_id",
      "patch_developer_units_by_id",
      "patch_notifications_by_id_read",
      "patch_profile",
      "patch_profile_notifications",
      "patch_stages_by_id",
      "post_developer_projects",
      "post_developer_projects_by_id_invitations",
      "post_developer_projects_by_id_units",
      "post_investor_favorites_by_project_id"
    ]);
  });

  it("cada nombre es único y es un nombre de tool válido", () => {
    const nombres = catalogo.map((t) => t.nombre);
    expect(new Set(nombres).size).toBe(nombres.length);
    expect(nombres.filter((n) => !/^[a-z0-9_]{1,64}$/.test(n))).toEqual([]);
  });

  it("ninguna tool sale de una ruta nunca, y su clase es la de su ruta", () => {
    expect(
      catalogo.filter((t) => rutas.get(clave(t))?.clase !== t.clase).map((t) => t.nombre)
    ).toEqual([]);
    expect(porNombre("post_notary_dossiers_by_id_sign")).toBeUndefined();
    expect(porNombre("post_certifier_stages_by_id_certify")).toBeUndefined();
    expect(porNombre("post_investor_invitations_by_id_accept")).toBeUndefined();
  });

  it("una de lectura es un GET que no muta ni sale del sistema", () => {
    const lecturas = catalogo.filter((t) => t.clase === "lectura");
    expect(lecturas.length).toBeGreaterThan(40);
    expect(lecturas.filter((t) => t.metodo !== "GET").map((t) => t.nombre)).toEqual([]);
    for (const t of lecturas) expect(t.anotaciones).toEqual(ANOTACIONES_POR_CLASE.lectura);
    expect(ANOTACIONES_POR_CLASE.lectura).toMatchObject({
      readOnlyHint: true,
      openWorldHint: false
    });
  });

  it("una libre muta sin tocar la cadena y su descripción lo dice", () => {
    const libres = catalogo.filter((t) => t.clase === "libre");
    expect(libres.filter((t) => t.metodo === "GET").map((t) => t.nombre)).toEqual([]);
    for (const t of libres) {
      expect(t.anotaciones).toEqual(ANOTACIONES_POR_CLASE.libre);
      expect(t.descripcion).toContain("without writing to the blockchain");
    }
    expect(ANOTACIONES_POR_CLASE.libre).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false
    });
  });

  it("la única ancla de v1 es el alta de proyecto, y dice que es irreversible y pide la clave", () => {
    const anclas = catalogo.filter((t) => t.clase === "ancla");
    expect(anclas.map((t) => t.nombre)).toEqual(["post_developer_projects"]);
    expect(anclas[0]?.anotaciones).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    });
    expect(anclas[0]?.descripcion).toContain("Cardano");
    expect(anclas[0]?.descripcion).toContain("idempotencyKey");
  });

  it("lo que sube o baja un archivo no es tool en v1", () => {
    for (const nombre of [
      "get_evidence_by_id_download",
      "get_investor_units_by_id_dossier_export_pdf",
      "put_developer_projects_by_id_cover",
      "post_developer_projects_by_id_stages_by_stage_id_evidence"
    ]) {
      expect(porNombre(nombre)).toBeUndefined();
    }
  });

  it("toda descripción marca el texto de terceros como dato", () => {
    expect(catalogo.filter((t) => !t.descripcion.includes("textoDeTerceros"))).toEqual([]);
  });

  it("la entrada es un JSON Schema cerrado y sin referencias, con cada parámetro de path requerido", () => {
    for (const t of catalogo) {
      expect(JSON.stringify(t.entrada)).not.toContain("$ref");
      expect(t.entrada).toMatchObject({ type: "object", additionalProperties: false });
      const enPath = t.parametros.filter((p) => p.en === "path").map((p) => p.nombre);
      expect(enPath).toEqual([...t.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
      for (const nombre of enPath) expect(t.entrada.required).toContain(nombre);
    }
  });

  it("las altas idempotentes reciben la clave como idempotencyKey y la mandan en su header", () => {
    const conClave = catalogo
      .filter((t) => t.parametros.some((p) => p.en === "header"))
      .map((t) => t.nombre);
    expect(conClave).toEqual([
      "post_developer_projects",
      "post_developer_projects_by_id_invitations",
      "post_developer_projects_by_id_units"
    ]);
    expect(porNombre("post_developer_projects")?.parametros).toEqual([
      { nombre: "idempotencyKey", en: "header", clave: "Idempotency-Key" }
    ]);
    expect(porNombre("post_developer_projects")?.entrada.required).toEqual(["body"]);
    expect(porNombre("get_developer_audit_log")?.parametros.map((p) => p.en)).toEqual([
      "query",
      "query",
      "query"
    ]);
  });

  it("es fail-closed: una operación sin ruta declarada no es tool", () => {
    const documento: DocumentoOpenApi = { paths: { "/api/v1/x": { get: {} } } };
    expect(catalogoDeTools(documento, new Map())).toEqual([]);
  });

  it("una operación sin parámetros ni respuestas declaradas da una entrada vacía", () => {
    const documento: DocumentoOpenApi = { paths: { "/api/v1/x": { get: {} } } };
    const [tool] = catalogoDeTools(
      documento,
      new Map([["GET /api/v1/x", { clase: "lectura", roles: ["developer"] }]])
    );
    expect(tool).toMatchObject({
      nombre: "get_x",
      parametros: [],
      entrada: { type: "object", properties: {}, additionalProperties: false }
    });
    expect(tool?.entrada).not.toHaveProperty("required");
  });

  it("una respuesta 2xx sin contenido declarado es un archivo y no entra", () => {
    const documento: DocumentoOpenApi = {
      paths: { "/api/v1/x": { get: { responses: { "200": {} } } } }
    };
    expect(
      catalogoDeTools(
        documento,
        new Map([["GET /api/v1/x", { clase: "lectura", roles: ["developer"] }]])
      )
    ).toEqual([]);
  });

  it("el nombre sale del método y del path, sin el prefijo y con los parámetros en snake", () => {
    expect(nombreDeTool("GET", "/api/v1/developer/projects/{id}/units")).toBe(
      "get_developer_projects_by_id_units"
    );
    expect(nombreDeTool("GET", "/api/v1/evidence/{bundleId}/proof/{fileHash}")).toBe(
      "get_evidence_by_bundle_id_proof_by_file_hash"
    );
    expect(nombreDeTool("GET", "/api/v1/notifications/unread-count")).toBe(
      "get_notifications_unread_count"
    );
  });
});

describe("los roles de cada ruta para el catálogo", () => {
  it("son los de su authorize, y una ruta sin authorize no tiene ninguno", () => {
    expect(rutas.get("POST /api/v1/developer/projects")?.roles).toEqual(["admin", "developer"]);
    expect(rutas.get("GET /api/v1/profile")?.roles).toEqual(userRoleSchema.options);
    expect(rutas.get("GET /api/v1/public/dossier/:shareToken")).toEqual({
      clase: "nunca",
      roles: []
    });
  });

  it("un procedimiento sin clase es nunca", () => {
    const sinClase = {
      "~orpc": {
        route: { method: "POST", path: "/sin-clase" },
        meta: { guard: { roles: ["developer"], acceso: "soloRol" } },
        handler: () => undefined
      }
    };
    expect(rutasParaAgente({ sinClase }).get("POST /api/v1/sin-clase")).toEqual({
      clase: "nunca",
      roles: ["developer"]
    });
  });
});

describe("lo que vuelve de una tool (SPEC-701 R6)", () => {
  it("un 2xx pasa por paraAgente", () => {
    expect(
      resultadoDeTool(
        200,
        { investorEmail: "x@y.z", currency: "USD", priceMinorUnits: 100 },
        "en-US"
      )
    ).toEqual({
      esError: false,
      contenido: { currency: "USD", priceMinorUnits: 100, priceFormatted: "$1.00" }
    });
    expect(resultadoDeTool(204, null, "es-AR")).toEqual({ esError: false, contenido: null });
  });

  it("un rechazo pasa por errorParaAgente", () => {
    expect(
      resultadoDeTool(403, { code: "FORBIDDEN", message: "Forbidden", data: { x: 1 } }, "es-AR")
    ).toEqual({
      esError: true,
      contenido: { status: 403, code: "FORBIDDEN", message: "Forbidden", data: { x: 1 } }
    });
  });
});
