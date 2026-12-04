import { Context, Schema } from "effect";
import { HttpApi } from "effect/http-api";
import { describe, expect, it } from "vitest";
import { ERROR_CODES } from "../errors";
import {
  Api,
  ClaseDeLaRuta,
  DossierNoEncontrado,
  ERRORES,
  Esquemas,
  esErrorDeApi,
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
});

describe("los esquemas: los mismos patrones y mensajes que zod", () => {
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
          regla: Context.get(mergedAnnotations, ReglaDeAcceso),
          clase: Context.get(mergedAnnotations, ClaseDeLaRuta)
        });
      }
    });
    expect(endpoints).toEqual([
      {
        path: "GET /api/v1/notary/dossiers/:id",
        regla: { roles: ["admin", "notary"], acceso: "soloRol" },
        clase: "lectura"
      }
    ]);
  });
});
