import { Context, Result, Schema } from "effect";
import { HttpApi } from "effect/http-api";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { passwordSchema } from "../auth";
import { CLASES_DE_AGENTE } from "../contract/index";
import { ERROR_CODES } from "../errors";
import { NPS_MINIMUM_RESPONSES } from "../nps";
import { SinCuotaEnElCable } from "./developer";
import { queryConSuTipo } from "./esquemas";
import { SinArchivosEnElCable } from "./evidence";
import {
  Api,
  ClaseDeLaRuta,
  DossierNoEncontrado,
  ERRORES,
  Esquemas,
  esErrorDeApi,
  NingunArchivoAceptado,
  PedidoInvalido,
  ReglaDeAcceso,
  SinSesion
} from "./index";

describe("ERRORES", () => {
  it("cada código del inventario tiene su error con tag, su status y su clave", () => {
    for (const [codigo, { status, clave }] of Object.entries(ERROR_CODES)) {
      const error = new ERRORES[codigo as keyof typeof ERRORES]();
      expect(error._tag).toBe(codigo);
      expect(error.status).toBe(status);
      expect(error.clave).toBe(clave);
    }
  });

  it("esErrorDeApi reconoce sus instancias y nada que solo se les parezca", () => {
    expect(esErrorDeApi(new ERRORES.NOT_FOUND())).toBe(true);
    expect(esErrorDeApi({ _tag: "NOT_FOUND" })).toBe(false);
    expect(esErrorDeApi({ _tag: "NO_EXISTE" })).toBe(false);
    expect(esErrorDeApi("NOT_FOUND")).toBe(false);
  });
});

describe("errorDeclarado: el cuerpo de un error que el contrato declara, el de oRPC", () => {
  const codificar = Schema.encodeSync(DossierNoEncontrado);
  const decodificar = Schema.decodeUnknownSync(DossierNoEncontrado);

  it("sin mensaje del caso, sale el del contrato", () => {
    expect(codificar(new ERRORES.NOT_FOUND())).toEqual({
      defined: true,
      code: "NOT_FOUND",
      status: 404,
      message: "Dossier not found"
    });
  });

  it("con mensaje del caso, sale ese", () => {
    expect(codificar(new ERRORES.NOT_FOUND({ message: "otro" })).message).toBe("otro");
  });

  it("del cable vuelve el error con tag, sin `defined` ni `status`", () => {
    const error = decodificar({
      defined: true,
      code: "NOT_FOUND",
      status: 404,
      message: "Dossier not found"
    });
    expect(error).toBeInstanceOf(ERRORES.NOT_FOUND);
    expect(error.message).toBe("Dossier not found");
  });
});

describe("los errores del guard: `defined: false`, y `data.issues` solo en el 400", () => {
  it("sin issues no hay `data`", () => {
    const cable = Schema.encodeSync(SinSesion.EnElCable)(
      new SinSesion.Clase({ message: "Missing or invalid token" })
    );
    expect(cable).toEqual({
      defined: false,
      code: "UNAUTHORIZED",
      status: 401,
      message: "Missing or invalid token"
    });
    expect(Schema.decodeUnknownSync(SinSesion.EnElCable)(cable)).toBeInstanceOf(SinSesion.Clase);
  });

  it("con issues van en `data.issues`, y vuelven", () => {
    const issues = [{ path: ["id"], message: "No tiene forma de id válido" }];
    const cable = Schema.encodeSync(PedidoInvalido.EnElCable)(
      new PedidoInvalido.Clase({ message: "Input validation failed", issues })
    );
    expect(cable).toEqual({
      defined: false,
      code: "BAD_REQUEST",
      status: 400,
      message: "Input validation failed",
      data: { issues }
    });
    expect(Schema.decodeUnknownSync(PedidoInvalido.EnElCable)(cable).issues).toEqual(issues);
  });

  it("el motivo de un 400 va en `data.code`, y vuelve", () => {
    const cable = Schema.encodeSync(PedidoInvalido.EnElCable)(
      new PedidoInvalido.Clase({ message: "Sin autoridad", codigo: "EVIDENCE_UNATTRIBUTED" })
    );
    expect(cable).toEqual({
      defined: false,
      code: "BAD_REQUEST",
      status: 400,
      message: "Sin autoridad",
      data: { code: "EVIDENCE_UNATTRIBUTED" }
    });
    expect(Schema.decodeUnknownSync(PedidoInvalido.EnElCable)(cable).codigo).toBe(
      "EVIDENCE_UNATTRIBUTED"
    );
  });
});

describe("un lote sin un solo archivo que entre", () => {
  it("lleva el motivo de cada uno, y vuelve", () => {
    const rejected = [{ index: 0, code: "UNSUPPORTED_FILE_TYPE" }] as const;
    const cable = Schema.encodeSync(SinArchivosEnElCable)(new NingunArchivoAceptado({ rejected }));
    expect(cable).toEqual({
      defined: true,
      code: "NO_FILES_ACCEPTED",
      status: 400,
      message: "No file was accepted",
      rejected
    });
    expect(Schema.decodeUnknownSync(SinArchivosEnElCable)(cable).rejected).toEqual(rejected);
  });
});

describe("los campos de la subida: `authoritative` es el de un formulario", () => {
  const leer = (authoritative?: string) =>
    Schema.decodeUnknownSync(Esquemas.CamposDeLaSubida)({
      evidenceType: "document",
      category: "planos",
      ...(authoritative !== undefined && { authoritative })
    }).authoritative;

  it.each(["true", "on", "1", "True", "TRUE", "On", "ON"])("%s se lee como true", (valor) => {
    expect(leer(valor)).toBe(true);
  });

  it.each(["false", "off", "0", ""])("%j se lee como false", (valor) => {
    expect(leer(valor)).toBe(false);
  });

  it("ausente queda sin decir, y se escribe como texto", () => {
    expect(leer()).toBeUndefined();
    expect(
      Schema.encodeSync(Esquemas.CamposDeLaSubida)({
        evidenceType: "document",
        category: "planos",
        authoritative: true
      }).authoritative
    ).toBe("true");
  });

  it.each(["sí", "maybe", "2"])("%s no es reconocible", (valor) => {
    expect(() => leer(valor)).toThrow("Valor booleano no reconocido");
  });
});

describe("los esquemas: los mismos patrones y mensajes que zod", () => {
  it("la contraseña: 8 caracteres por abajo, 72 bytes por arriba (bcrypt)", () => {
    const decodificar = Schema.decodeUnknownSync(Esquemas.Password);
    expect(decodificar("12345678")).toBe("12345678");
    expect(() => decodificar("1234567")).toThrow("al menos 8 caracteres");
    expect(decodificar("ñ".repeat(36))).toBe("ñ".repeat(36));
    expect(() => decodificar("ñ".repeat(37))).toThrow("superar los 72 bytes");
  });

  it("un id, un hash y un TXID", () => {
    expect(Schema.is(Esquemas.Cuid)("a".repeat(24))).toBe(true);
    expect(Schema.is(Esquemas.Cuid)("NO-VALE")).toBe(false);
    expect(Schema.is(Esquemas.Sha256Hex)("a".repeat(64))).toBe(true);
    expect(Schema.is(Esquemas.Sha256Hex)("A".repeat(64))).toBe(false);
    expect(Schema.is(Esquemas.Txid)("A".repeat(64))).toBe(true);
    expect(() => Schema.decodeUnknownSync(Esquemas.Cuid)("x")).toThrow(
      "No tiene forma de id válido"
    );
  });

  it("una firma lleva `signedAt` y `anchor` solo si los tiene: ni `null` ni `undefined`", () => {
    const firma = { dossierId: "d1", masterHash: "a".repeat(64) };
    expect(Schema.decodeUnknownSync(Esquemas.FirmaDelDossier)(firma)).toEqual(firma);
    expect(() =>
      Schema.decodeUnknownSync(Esquemas.FirmaDelDossier)({ ...firma, signedAt: null })
    ).toThrow();
    expect(() =>
      Schema.decodeUnknownSync(Esquemas.RechazarDossier)({ note: "", masterHash: firma.masterHash })
    ).toThrow();
  });

  it("una password y un email: lo que Zod acepta y con qué mensaje rechaza", () => {
    const mensajesDeEffect = (valor: string) => {
      const resultado = Schema.decodeUnknownResult(Esquemas.Password)(valor);
      return Result.isSuccess(resultado) ? [] : [resultado.failure.message];
    };
    const mensajesDeZod = (esquema: z.ZodType, valor: unknown) => {
      const resultado = esquema.safeParse(valor);
      return resultado.success ? [] : resultado.error.issues.map((i) => i.message);
    };
    for (const pw of ["corta", "ocho-car", "ñ".repeat(36), "ñ".repeat(37), "x".repeat(72)]) {
      expect(mensajesDeEffect(pw)).toEqual(mensajesDeZod(passwordSchema, pw));
    }
    for (const email of ["a@b.co", "no-es-un-email", "a.b+c@sub.dominio.com.ar", "@x.com"]) {
      expect(Schema.is(Esquemas.Email)(email)).toBe(z.email().safeParse(email).success);
    }
  });

  it("la encuesta: un entero de 0 a 10, y un comentario opcional que se mide sin sus espacios", () => {
    const decodificar = Schema.decodeUnknownSync(Esquemas.ResponderEncuesta);
    for (const score of [0, 10]) expect(decodificar({ score })).toEqual({ score });
    for (const score of [11, -1, 7.5]) expect(() => decodificar({ score })).toThrow();
    expect(decodificar({ score: 9, comment: "" })).toEqual({ score: 9, comment: "" });
    const largo = "a".repeat(1000);
    expect(decodificar({ score: 9, comment: ` ${largo}\n` }).comment).toBe(largo);
    expect(() => decodificar({ score: 9, comment: `${largo}a` })).toThrow();
  });

  it("las métricas: una tasa es de 0 a 1 o `null`, y la de disputas puede pasar de 1", () => {
    const completitud = (rate: number | null) => ({
      perUnit: [{ unitId: "u", completedRequired: 0, totalRequired: 0, rate }],
      overallRate: null
    });
    expect(Schema.is(Esquemas.CompletitudDocumental)(completitud(null))).toBe(true);
    expect(Schema.is(Esquemas.CompletitudDocumental)(completitud(100))).toBe(false);

    const metricas = {
      signedContractsCount: 0,
      evidenceBundlesCount: 0,
      releasesCount: 0,
      uniqueWalletsCount: null,
      declaredValueByCurrency: [],
      documentCompletenessRate: null,
      disputesCount: 0,
      disputeRate: null,
      nps: {
        promoters: 0,
        passives: 0,
        detractors: 0,
        responseCount: 0,
        sentCount: 0,
        score: null,
        minimumResponses: NPS_MINIMUM_RESPONSES,
        belowMinimum: true
      }
    };
    const vale = Schema.is(Esquemas.MetricasDelPiloto);
    expect(vale(metricas)).toBe(true);
    expect(vale({ ...metricas, uniqueWalletsCount: 1 })).toBe(false);
    expect(vale({ ...metricas, disputeRate: 1.5 })).toBe(true);
    expect(vale({ ...metricas, disputeRate: -0.1 })).toBe(false);
    expect(vale({ ...metricas, nps: { ...metricas.nps, score: 101 } })).toBe(false);
  });

  it("un aviso: la clave y sus params, que son strings o números, y `readAt` null si no se leyó", () => {
    const aviso = {
      id: "n1",
      category: "stage",
      titleKey: "notifications.stage.advanced",
      params: { stageName: "Cimentación", n: 1 },
      unitId: null,
      readAt: null,
      createdAt: "2026-12-04T12:00:00.000Z"
    };
    const decodificar = Schema.decodeUnknownSync(Esquemas.Notificacion);
    expect(decodificar({ ...aviso, readAt: aviso.createdAt }).readAt).toEqual(
      new Date(aviso.createdAt)
    );
    expect(decodificar(aviso).readAt).toBeNull();
    expect(() => decodificar({ ...aviso, params: { a: { b: true } } })).toThrow();
    expect(() => decodificar({ ...aviso, category: "billing" })).toThrow();
    expect(Schema.is(Esquemas.NoLeidas)({ unread: -1 })).toBe(false);

    const filtro = Schema.is(Esquemas.FiltroDeNotificaciones);
    expect(filtro({})).toBe(true);
    expect(filtro({ unitId: "u1", category: "document" })).toBe(true);
    expect(filtro({ unitId: "" })).toBe(false);
    expect(filtro({ category: "otra" })).toBe(false);
  });

  it("una disputa: el motivo se mide sin sus espacios, y el desenlace es un enum cerrado", () => {
    const stageId = "a".repeat(24);
    const abrir = Schema.decodeUnknownSync(Esquemas.AbrirDisputa);
    expect(abrir({ stageId, reason: " No corresponde " }).reason).toBe("No corresponde");
    expect(() => abrir({ stageId, reason: "   " })).toThrow();
    expect(() => abrir({ stageId, reason: "a".repeat(2001) })).toThrow();

    const resolver = Schema.is(Esquemas.ResolverDisputa);
    expect(resolver({ resolution: "x", outcome: "RefundAgreed" })).toBe(true);
    expect(resolver({ resolution: "x", outcome: "Ganó" })).toBe(false);

    const filtro = Schema.is(Esquemas.FiltroDeDisputas);
    expect(filtro({})).toBe(false);
    expect(filtro({ projectId: stageId, status: "Open" })).toBe(true);
  });

  it("el alta de un proyecto exige el punto, y en rango; el estado no se escribe (D-097, D-110)", () => {
    const decodificar = Schema.decodeUnknownSync(Esquemas.CrearProyecto);
    const alta = { name: "Torre Norte", slug: "torre-norte", latitude: -34.6, longitude: -58.4 };
    expect(decodificar(alta).totalUnits).toBe(0);
    expect(decodificar({ ...alta, status: "completed" })).not.toHaveProperty("status");
    expect(() => decodificar({ name: "Torre Norte", slug: "torre-norte" })).toThrow();
    expect(() => decodificar({ ...alta, latitude: -91 })).toThrow();
    expect(() => decodificar({ ...alta, longitude: 181 })).toThrow();
    expect(Schema.is(Esquemas.ActualizarProyecto)({})).toBe(true);
  });

  it("el alta del developer: el punto, sin estado, y diez etapas que suman 10000 (D-097, D-112)", () => {
    const vale = (extra: object) =>
      Schema.decodeUnknownExit(Esquemas.CrearProyectoDelDeveloper, { onExcessProperty: "error" })({
        name: "Torre Norte",
        slug: "torre-norte",
        latitude: -34.6,
        longitude: -58.4,
        ...extra
      })._tag === "Success";
    const etapas = (extra: object = {}, pesos: number[] = Array(10).fill(1000)) => ({
      stages: pesos.map((weightBps) => ({ weightBps, ...extra }))
    });
    const clave = "a".repeat(56);

    expect(vale({})).toBe(true);
    expect(vale({ latitude: undefined })).toBe(false);
    expect(vale({ longitude: 181 })).toBe(false);
    expect(vale({ status: "planning" })).toBe(false);

    expect(vale({ estimatedDelivery: "2028-02-29" })).toBe(true);
    expect(vale({ estimatedDelivery: "2028-02-29T00:00:00Z" })).toBe(true);
    expect(vale({ estimatedDelivery: "2027-02-29" })).toBe(false);
    expect(vale({ estimatedDelivery: "2028-13-01" })).toBe(false);
    expect(vale({ estimatedDelivery: "marzo 2028" })).toBe(false);

    expect(vale(etapas())).toBe(true);
    expect(vale(etapas({}, [...Array(9).fill(1000), 900]))).toBe(false);
    expect(vale(etapas({}, Array(9).fill(1000)))).toBe(false);
    expect(vale(etapas({ review: { keys: [clave], threshold: 1 } }))).toBe(true);
    expect(vale(etapas({ review: { keys: [clave], threshold: 2 } }))).toBe(false);
    expect(vale(etapas({ review: { keys: [clave, clave], threshold: 1 } }))).toBe(false);
  });

  it("sin cuota de anclajes, el error dice el tope, de ida y de vuelta", () => {
    const cable = {
      defined: true,
      code: "ANCHOR_QUOTA_EXCEEDED",
      status: 429,
      message: "Daily anchoring quota exceeded",
      data: { quota: 50 }
    };
    const error = Schema.decodeUnknownSync(SinCuotaEnElCable)(cable);
    expect(error.quota).toBe(50);
    expect(Schema.encodeSync(SinCuotaEnElCable)(error)).toEqual(cable);
  });

  it("una dirección se busca sin los espacios de los bordes, y tiene de 3 a 200 caracteres", () => {
    const decodificar = Schema.decodeUnknownExit(Esquemas.BuscarDireccion);
    expect(decodificar({ q: "  Libertador 7200 " })).toMatchObject({
      _tag: "Success",
      value: { q: "Libertador 7200" }
    });
    expect(decodificar({ q: " ab " })._tag).toBe("Failure");
    expect(decodificar({ q: "x".repeat(201) })._tag).toBe("Failure");
  });

  it("un instante es el que aceptaba Zod, y de un día que existe", () => {
    const vale = Schema.is(Esquemas.Instante);
    for (const v of [
      "2030-06-01T00:00:00Z",
      "2030-06-01T00:00Z",
      "2030-06-01T00:00:00.123Z",
      "2028-02-29T10:00:00Z",
      "2030-02-29T10:00:00Z",
      "2030-06-01T24:00:00Z",
      "2030-06-01T00:00:00-03:00",
      "2030-06-01",
      "2030",
      ""
    ]) {
      expect([v, vale(v)]).toEqual([v, z.iso.datetime().safeParse(v).success]);
    }
  });

  it("el listado rechaza un estado o un bbox que no son, en vez de ignorarlos", () => {
    const vale = Schema.is(Esquemas.FiltroDeProyectos);
    expect(vale({})).toBe(true);
    expect(vale({ status: "in_progress", bbox: "-1.5,2,3.2,4", sort: "delivery" })).toBe(true);
    expect(vale({ status: "activo" })).toBe(false);
    expect(vale({ bbox: "1,2,3" })).toBe(false);
    expect(vale({ q: "x".repeat(121) })).toBe(false);
  });

  it("el perfil del developer no lleva puntaje (D-094)", () => {
    const perfil = {
      organization: { id: "o1", name: "Norte SA", slug: "norte", bio: null, foundedYear: null },
      stats: { projectsDelivered: 0, unitsSold: 0, investors: 0, yearsInBusiness: null },
      previousProjects: [],
      activeProjects: []
    };
    const estricto = Schema.decodeUnknownSync(Esquemas.PerfilDelDeveloper, {
      onExcessProperty: "error"
    });
    expect(estricto(perfil)).toEqual(perfil);
    expect(() => estricto({ ...perfil, stats: { ...perfil.stats, rating: 4.8 } })).toThrow();
  });

  it("la etapa del certifier: sin evidencia vale, y su estado es uno de la FSM", () => {
    const etapa = {
      id: "s1",
      name: "Cimentación",
      sequenceOrder: 1,
      state: "Pending",
      validationCritical: true,
      weightBps: 1000,
      policy: null,
      projectId: "p1",
      projectName: "Torre Norte",
      evidence: [],
      bundle: null,
      history: []
    };
    const vale = Schema.is(Esquemas.EtapaDelCertifier);
    expect(vale(etapa)).toBe(true);
    expect(vale({ ...etapa, state: "Cancelled" })).toBe(false);

    const kpis = { assigned: 3, certified: 1, observed: 1, totalStages: 5 };
    expect(Schema.is(Esquemas.KpisDelCertifier)(kpis)).toBe(true);
    expect(Schema.is(Esquemas.KpisDelCertifier)({ ...kpis, assigned: -1 })).toBe(false);
  });

  it("un certificado sin TXID es null, y su anclaje es uno de los tres estados reales", () => {
    const pagina = (anchorStatus: string | null) => ({
      items: [
        {
          stageId: "s1",
          stageName: "Cimentación",
          projectName: "Torre Norte",
          certifiedAt: null,
          commitmentHash: null,
          txid: null,
          anchorStatus
        }
      ],
      nextCursor: null
    });
    const vale = Schema.is(Esquemas.PaginaDeCertificados);
    expect(vale(pagina(null))).toBe(true);
    expect(vale(pagina("Broadcasting"))).toBe(false);
  });

  it("corregir una etapa no toca su estado, y la nota de una observación es obligatoria", () => {
    expect(
      Schema.decodeUnknownSync(Esquemas.ActualizarEtapa)({ name: "x", state: "Completed" })
    ).toEqual({ name: "x" });
    const nota = Schema.is(Esquemas.ObservarEtapa);
    expect(nota({ note: "" })).toBe(false);
    expect(nota({ note: "a".repeat(2000) })).toBe(true);
    expect(nota({ note: "a".repeat(2001) })).toBe(false);
  });

  it("una lista de ids va separada por comas, sin espacios", () => {
    const id = "a".repeat(24);
    const vale = Schema.is(Esquemas.ListaDeIds);
    expect(vale(id)).toBe(true);
    expect(vale(`${id},${id}`)).toBe(true);
    expect(vale(`${id}, ${id}`)).toBe(false);
    expect(vale("")).toBe(false);
  });

  it("una fecha viaja en ISO y adentro es un Date", () => {
    const iso = "2026-12-04T12:00:00.000Z";
    expect(Schema.decodeUnknownSync(Esquemas.Fecha)(iso)).toEqual(new Date(iso));
    expect(Schema.encodeSync(Esquemas.Fecha)(new Date(iso))).toBe(iso);
  });
});

describe("el Api", () => {
  it("cada endpoint anota su regla y su clase de agente", () => {
    const endpoints: { path: string; regla: unknown; clase: unknown }[] = [];
    HttpApi.reflect(Api, {
      onGroup: () => {},
      onEndpoint: ({ endpoint, mergedAnnotations }) => {
        endpoints.push({
          path: `${endpoint.method} ${endpoint.path}`,
          regla: Context.getUnsafe(mergedAnnotations, ReglaDeAcceso),
          clase: Context.getUnsafe(mergedAnnotations, ClaseDeLaRuta)
        });
      }
    });
    expect(endpoints.map((e) => e.path)).toEqual([
      "POST /api/v1/auth/login",
      "GET /api/v1/auth/me",
      "GET /api/v1/notary/kpis",
      "GET /api/v1/notary/dossiers/pending",
      "GET /api/v1/notary/dossiers/:id",
      "GET /api/v1/notary/signatures",
      "GET /api/v1/investor/units/:id/dossier",
      "POST /api/v1/notary/dossiers/:id/sign",
      "POST /api/v1/notary/dossiers/:id/reject",
      "GET /api/v1/notary/dossiers/:id/sections",
      "POST /api/v1/notary/dossiers/:id/sections",
      "POST /api/v1/investor/units/:id/dossier/share",
      "GET /api/v1/investor/units/:id/dossier/export.pdf",
      "GET /api/v1/public/dossier/:shareToken",
      "GET /api/v1/profile",
      "PATCH /api/v1/profile",
      "PATCH /api/v1/profile/notifications",
      "GET /api/v1/users",
      "POST /api/v1/users",
      "GET /api/v1/users/:id",
      "PATCH /api/v1/users/:id",
      "DELETE /api/v1/users/:id",
      "GET /api/v1/passkeys",
      "POST /api/v1/passkeys/registration-options",
      "POST /api/v1/passkeys",
      "DELETE /api/v1/passkeys/:id",
      "GET /api/v1/wallets",
      "POST /api/v1/wallets/challenge",
      "POST /api/v1/wallets",
      "DELETE /api/v1/wallets/:id",
      "POST /api/v1/investor/units/:id/opens",
      "POST /api/v1/stages/:id/opens",
      "POST /api/v1/evidence/:id/opens",
      "POST /api/v1/investor/surveys/:token/respond",
      "GET /api/v1/admin/nps",
      "GET /api/v1/admin/document-completeness",
      "GET /api/v1/admin/pilot-metrics",
      "GET /api/v1/notifications/unread-count",
      "PATCH /api/v1/notifications/:id/read",
      "GET /api/v1/investor/notifications",
      "GET /api/v1/audit-logs",
      "GET /api/v1/audit-logs/telemetry/reservation-to-escrow",
      "POST /api/v1/disputes",
      "GET /api/v1/disputes",
      "POST /api/v1/disputes/:id/resolve",
      "GET /api/v1/evidence/:id",
      "GET /api/v1/evidence/:id/download",
      "PATCH /api/v1/evidence/:id",
      "POST /api/v1/evidence/reconcile",
      "POST /api/v1/evidence/:id/anchor",
      "DELETE /api/v1/evidence/:id",
      "GET /api/v1/evidence/:bundleId/proof/:fileHash",
      "GET /api/v1/evidence/:bundleId/files",
      "POST /api/v1/developer/projects/:id/stages/:stageId/evidence",
      "GET /api/v1/stages/:id",
      "PATCH /api/v1/stages/:id",
      "PATCH /api/v1/stages/:id/state",
      "GET /api/v1/certifier/kpis",
      "GET /api/v1/certifier/assignments",
      "GET /api/v1/certifier/stages/:id",
      "POST /api/v1/certifier/stages/:id/certify",
      "POST /api/v1/certifier/stages/:id/observe",
      "GET /api/v1/certifier/certificates",
      "GET /api/v1/certifier/invitations",
      "POST /api/v1/certifier/invitations/:id/accept",
      "POST /api/v1/certifier/invitations/:id/decline",
      "GET /api/v1/projects",
      "POST /api/v1/projects",
      "GET /api/v1/projects/:id",
      "PATCH /api/v1/projects/:id",
      "DELETE /api/v1/projects/:id",
      "GET /api/v1/projects/:id/members",
      "POST /api/v1/projects/:id/members",
      "POST /api/v1/projects/:id/certifier-invitations",
      "GET /api/v1/projects/:id/certifier-invitations",
      "GET /api/v1/projects/:id/documents",
      "GET /api/v1/projects/:id/building-schematic",
      "GET /api/v1/projects/:id/developer",
      "GET /api/v1/projects/:id/stages",
      "GET /api/v1/projects/:id/stages/:stageId",
      "POST /api/v1/projects/:id/stages/:stageId/retry-anchor",
      "GET /api/v1/developer/projects",
      "POST /api/v1/developer/projects",
      "GET /api/v1/developer/projects/:id",
      "GET /api/v1/developer/progress",
      "GET /api/v1/developer/documents",
      "POST /api/v1/developer/documents",
      "GET /api/v1/developer/audit-log",
      "GET /api/v1/developer/kpis",
      "GET /api/v1/developer/geocode",
      "PUT /api/v1/developer/projects/:id/cover",
      "GET /api/v1/public/projects/:id/cover",
      "PUT /api/v1/developer/contracts/:id/document",
      "GET /api/v1/contracts/:id/document",
      "GET /api/v1/notary/contracts/:id/document",
      "POST /api/v1/investor/contracts/:id/document/confirm"
    ]);
    // Lo que atestigua o consiente no lo hace un agente (SPEC-701 invariante 2).
    expect(CLASES_DE_AGENTE).toEqual(expect.arrayContaining(endpoints.map((e) => e.clase)));
    expect(endpoints.map((e) => e.clase)).toEqual([
      "nunca",
      "lectura",
      ...Array(5).fill("lectura"),
      ...Array(5).fill("nunca"),
      "lectura",
      "nunca",
      "lectura",
      "libre",
      "libre",
      ...Array(5).fill("nunca"),
      // Una passkey y una wallet son una persona frente a su dispositivo (D-112).
      ...Array(8).fill("nunca"),
      // Abrir algo es de quien lo tuvo en pantalla.
      ...Array(3).fill("nunca"),
      // La encuesta la contesta la persona; el resumen y las métricas son del admin.
      ...Array(4).fill("nunca"),
      "lectura",
      "libre",
      "lectura",
      // El registro entero es del admin.
      ...Array(2).fill("nunca"),
      // Reclamar y resolver son de una persona; leer lo abierto, no.
      "nunca",
      "lectura",
      "nunca",
      ...Array(2).fill("lectura"),
      ...Array(4).fill("nunca"),
      ...Array(2).fill("lectura"),
      "nunca",
      "lectura",
      "libre",
      "ancla",
      ...Array(3).fill("lectura"),
      // Certificar y observar atestiguan (D-026).
      ...Array(2).fill("nunca"),
      ...Array(2).fill("lectura"),
      ...Array(2).fill("nunca"),
      // El proyecto: lo escribe el admin, y reintentar un anclaje es suyo.
      "lectura",
      "nunca",
      "lectura",
      ...Array(2).fill("nunca"),
      "lectura",
      ...Array(3).fill("nunca"),
      ...Array(5).fill("lectura"),
      "nunca",
      // El developer: dar de alta y anclar un documento gastan de la wallet; la portada, no.
      "lectura",
      "ancla",
      ...Array(3).fill("lectura"),
      "ancla",
      ...Array(3).fill("lectura"),
      "libre",
      "nunca",
      // El contrato trae los datos de las partes: ningún agente lo sube, lo baja ni lo confirma.
      ...Array(4).fill("nunca")
    ]);
    expect(endpoints[0]?.regla).toEqual({ sinSesion: true });
    expect(endpoints[4]?.regla).toEqual({ roles: ["admin", "notary"], acceso: "soloRol" });
  });
});

describe("queryConSuTipo: el OpenAPI de un query describe lo que significa, no el string", () => {
  it("reescribe los campos del query que conoce, y deja el resto", () => {
    const transformar = queryConSuTipo(Esquemas.PorCursor);
    const operacion = transformar({
      operationId: "x",
      parameters: [
        { name: "limit", in: "query", schema: { type: "string" } },
        { name: "cursor", in: "query", schema: { type: "string" } },
        { name: "otro", in: "query", schema: { type: "string" } },
        { name: "limit", in: "path", schema: { type: "string" } }
      ]
    });
    expect(operacion.operationId).toBe("x");
    expect(operacion.parameters).toEqual([
      {
        name: "limit",
        in: "query",
        schema: { type: "integer", minimum: 1, maximum: 100, default: 20 }
      },
      { name: "cursor", in: "query", schema: { type: "string" } },
      { name: "otro", in: "query", schema: { type: "string" } },
      { name: "limit", in: "path", schema: { type: "string" } }
    ]);
  });

  it("un `limit` que falta es 20, y fuera de 1 a 100 no decodifica", () => {
    const query = Schema.Struct(Esquemas.PorCursor);
    expect(Schema.decodeUnknownSync(query)({})).toEqual({ limit: 20 });
    expect(Schema.decodeUnknownSync(query)({ limit: "5", cursor: "k" })).toEqual({
      limit: 5,
      cursor: "k"
    });
    expect(() => Schema.decodeUnknownSync(query)({ limit: "0" })).toThrow();
    expect(() => Schema.decodeUnknownSync(query)({ limit: "2.5" })).toThrow();
  });
});
