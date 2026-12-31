import { existsSync, readdirSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { createId } from "../src/db/id.js";
import { db } from "../src/lib/db.js";
import { storage } from "../src/lib/storage.js";
import { FIXTURES } from "./global-setup.js";
import { escuchar } from "./helpers/escuchar.js";
import { firmaPara } from "./helpers/passkey.js";
import { crearStageMinteado, siguienteOrden } from "./helpers/stages.js";

vi.mock("@plataforma/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@plataforma/shared")>()),
  EVIDENCE_MAX_FILE_BYTES: 64 * 1024
}));

const disco = vi.hoisted(() => ({ carpeta: null as string | null }));

vi.mock("../src/lib/upload.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/upload.js")>();
  return {
    ...real,
    rutaDeSubida: (nombre: string) =>
      disco.carpeta ? `${disco.carpeta}/${nombre}` : real.rutaDeSubida(nombre)
  };
});

const pdf = () => Buffer.from(`%PDF-1.4\nevidencia ${createId()}\n%%EOF\n`);
const archivosEnDisco = () => {
  const dir = process.env.UPLOAD_DIR!;
  return existsSync(dir) ? readdirSync(dir).length : 0;
};

let miembro: string;
let projectId: string;
let actorId: string;

const nuevoStage = async () =>
  (
    await crearStageMinteado({
      projectId,
      name: "Stage de cobertura A2",
      sequenceOrder: siguienteOrden(),
      actorUserId: actorId
    })
  ).id;

const cerrar = (sId: string) =>
  db
    .updateTable("Stage")
    .set({ state: "Completed", certifiedAt: new Date(), updatedAt: new Date() })
    .where("id", "=", sId)
    .execute();

const evidenciasDe = (sId: string) =>
  db.selectFrom("Evidence").select("id").where("stageId", "=", sId).execute();

const url = (sId: string) => `/api/v1/developer/projects/${projectId}/stages/${sId}/evidence`;

const subir = async (sId: string) => {
  const archivo = pdf();
  return request(app)
    .post(url(sId))
    .set("Authorization", `Bearer ${miembro}`)
    .field("evidenceType", "document")
    .field("category", "avance")
    .field("signature", await firmaPara(miembro, sId, [archivo]))
    .attach("file", archivo, { filename: "a.pdf", contentType: "application/pdf" });
};

beforeAll(async () => {
  miembro = (
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: FIXTURES.activo.email, password: FIXTURES.activo.password })
  ).body.token;
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  actorId = (
    await db
      .selectFrom("User")
      .select("id")
      .where("email", "=", FIXTURES.activo.email)
      .executeTakeFirstOrThrow()
  ).id;
});

afterEach(() => {
  disco.carpeta = null;
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db.destroy();
});

const LIMITE = "--limite";
const campo = (nombre: string, valor: string) =>
  `${LIMITE}\r\ncontent-disposition: form-data; name="${nombre}"\r\n\r\n${valor}\r\n`;
const cabeceraDelArchivo = (nombre = "a.pdf", clave = "file") =>
  `${LIMITE}\r\ncontent-disposition: form-data; name="${clave}"; filename="${nombre}"\r\ncontent-type: application/pdf\r\n\r\n`;
const FIN = `\r\n${LIMITE}--\r\n`;

/** Una subida abierta, por partes: el cliente manda lo que el test le diga, cuando se lo diga. */
async function subidaPorPartes(sId: string) {
  const servidor = await escuchar(app);
  const pedido = http.request({
    port: (servidor.address() as AddressInfo).port,
    host: "127.0.0.1",
    method: "POST",
    path: url(sId),
    headers: {
      authorization: `Bearer ${miembro}`,
      "content-type": `multipart/form-data; boundary=${LIMITE.slice(2)}`
    }
  });
  const respuesta = new Promise<{ status: number; body: Record<string, unknown> }>((ok, mal) => {
    pedido.on("error", mal);
    pedido.on("response", async (res) => {
      let texto = "";
      for await (const pedazo of res) texto += pedazo;
      ok({ status: res.statusCode!, body: JSON.parse(texto) });
    });
  });
  respuesta.catch(() => {});
  return {
    pedido,
    respuesta,
    cerrar: () =>
      new Promise((r) => {
        servidor.close(r);
        servidor.closeAllConnections();
      })
  };
}

describe("POST .../evidence — una etapa cerrada se rechaza antes de recibir", () => {
  it("contesta el 409 sin escribir en disco, cuando el cliente terminó de mandar", async () => {
    const sId = await nuevoStage();
    await cerrar(sId);
    const antes = archivosEnDisco();
    const { pedido, respuesta, cerrar: apagar } = await subidaPorPartes(sId);

    pedido.write(cabeceraDelArchivo());
    pedido.write(Buffer.alloc(32 * 1024, 0x42));
    pedido.end(FIN);

    expect(await respuesta).toMatchObject({
      status: 409,
      body: { code: "STAGE_ALREADY_COMPLETED" }
    });
    expect(archivosEnDisco()).toBe(antes);
    await apagar();
  });

  it("un cliente que sigue mandando bytes más allá del tope no es una subida: se le corta la conexión", async () => {
    const sId = await nuevoStage();
    await cerrar(sId);
    const antes = archivosEnDisco();
    const { pedido, respuesta, cerrar: apagar } = await subidaPorPartes(sId);

    pedido.write(cabeceraDelArchivo());
    pedido.write(Buffer.alloc(2 * 1024 * 1024, 0x42));

    await expect(respuesta).rejects.toThrow();
    expect(archivosEnDisco()).toBe(antes);
    await apagar();
  });

  it("si mirar el stage falla, es 500 y no queda nada", async () => {
    const sId = await nuevoStage();
    const original = db.selectFrom.bind(db);
    vi.spyOn(db, "selectFrom").mockImplementation(((tabla: string) => {
      if (tabla === "Stage") throw new Error("base caída");
      return original(tabla as never);
    }) as typeof db.selectFrom);

    const res = await subir(sId);

    expect(res.status).toBe(500);
  });
});

describe("POST .../evidence — lo que no es una subida", () => {
  it("un POST en JSON es 415", async () => {
    const res = await request(app)
      .post(url(await nuevoStage()))
      .set("Authorization", `Bearer ${miembro}`)
      .send({ evidenceType: "document", category: "avance" });

    expect(res.status).toBe(415);
  });

  it.each([
    [
      "un archivo en otro campo",
      `${cabeceraDelArchivo("a.pdf", "otro")}%PDF-1.4${FIN}`,
      "Unexpected file field"
    ],
    [
      "un multipart que termina sin cerrar",
      `${cabeceraDelArchivo()}%PDF-1.4`,
      "Malformed multipart body: Parse"
    ],
    ["un multipart sin archivos", `${campo("category", "a")}${LIMITE}--\r\n`, "File is required"]
  ])("%s es 400 y no deja nada", async (_, cuerpo, mensaje) => {
    const antes = archivosEnDisco();
    const { pedido, respuesta, cerrar: apagar } = await subidaPorPartes(await nuevoStage());

    pedido.end(cuerpo);

    expect(await respuesta).toMatchObject({ status: 400, body: { message: mensaje } });
    expect(archivosEnDisco()).toBe(antes);
    await apagar();
  });

  it("un campo repetido no se elige: 400 con el campo", async () => {
    const { pedido, respuesta, cerrar: apagar } = await subidaPorPartes(await nuevoStage());

    pedido.write(campo("category", "a") + campo("category", "b") + campo("category", "c"));
    pedido.write(campo("evidenceType", "document") + cabeceraDelArchivo());
    pedido.end(`%PDF-1.4${FIN}`);

    const { status, body } = await respuesta;
    expect(status).toBe(400);
    expect(body).toMatchObject({ data: { issues: [{ path: ["category"] }] } });
    await apagar();
  });
});

describe("POST .../evidence — mientras suben los bytes", () => {
  const conUnArchivoAMedias = async (sId: string) => {
    const antes = archivosEnDisco();
    const subida = await subidaPorPartes(sId);
    subida.pedido.write(campo("evidenceType", "document") + campo("category", "avance"));
    subida.pedido.write(`${cabeceraDelArchivo()}%PDF-1.4\n`);
    await vi.waitFor(() => expect(archivosEnDisco()).toBe(antes + 1));
    return { ...subida, antes };
  };

  it("si el stage se cierra, el segundo chequeo lo ve: 409, sin filas y sin temporales", async () => {
    const sId = await nuevoStage();
    const { pedido, respuesta, antes, cerrar: apagar } = await conUnArchivoAMedias(sId);

    await cerrar(sId);
    pedido.end(FIN);

    expect(await respuesta).toMatchObject({
      status: 409,
      body: { code: "STAGE_ALREADY_COMPLETED" }
    });
    expect(await evidenciasDe(sId)).toHaveLength(0);
    expect(archivosEnDisco()).toBe(antes);
    await apagar();
  });

  it("si el cliente corta a mitad de un archivo, no queda el temporal ni una fila", async () => {
    const sId = await nuevoStage();
    const { pedido, antes, cerrar: apagar } = await conUnArchivoAMedias(sId);

    pedido.destroy();

    await vi.waitFor(() => expect(archivosEnDisco()).toBe(antes));
    expect(await evidenciasDe(sId)).toHaveLength(0);
    await apagar();
  });
});

describe("POST .../evidence — el nombre del archivo", () => {
  it("se guarda sin la carpeta y con sus acentos", async () => {
    const archivo = pdf();
    const sId = await nuevoStage();
    const { pedido, respuesta, cerrar: apagar } = await subidaPorPartes(sId);

    pedido.write(campo("evidenceType", "document") + campo("category", "avance"));
    pedido.write(campo("signature", await firmaPara(miembro, sId, [archivo])));
    pedido.write(cabeceraDelArchivo("obra/Señalización.pdf"));
    pedido.write(archivo);
    pedido.end(FIN);

    expect(await respuesta).toMatchObject({
      status: 201,
      body: { evidences: [{ originalFilename: "Señalización.pdf" }] }
    });
    await apagar();
  });
});

describe("POST .../evidence — con el storage en R2", () => {
  it("lo guardado no es el temporal: el temporal se borra al confirmar", async () => {
    const sId = await nuevoStage();
    const antes = archivosEnDisco();
    const original = storage.put.bind(storage);
    vi.spyOn(storage, "put").mockImplementation(async (entrada) => ({
      ...(await original(entrada)),
      storageRef: entrada.key
    }));

    const res = await subir(sId);

    expect(res.status).toBe(201);
    const [fila] = await db
      .selectFrom("Evidence")
      .select(["storagePath", "storedFilename"])
      .where("stageId", "=", sId)
      .execute();
    expect(fila?.storagePath).toBe(`evidence/${projectId}/${fila?.storedFilename}`);
    expect(archivosEnDisco()).toBe(antes);
  });
});

// El INSERT de las evidencias rechaza al ejecutarse, con cualquier cadena del builder antes.
// El insert de la evidencia viaja en un `enLote`, que lo compila en vez de ejecutarlo: falla en los dos.
function insertQueFalla(error: Error) {
  const consulta: object = new Proxy(
    {},
    {
      get: (_, clave) => {
        if (clave === "execute") return () => Promise.reject(error);
        if (clave === "compile")
          return () => {
            throw error;
          };
        return () => consulta;
      }
    }
  );
  vi.spyOn(db, "insertInto").mockImplementationOnce(
    () => consulta as ReturnType<typeof db.insertInto>
  );
}

describe("POST .../evidence — fallas de infraestructura al confirmar", () => {
  it("si el disco no deja escribir, es 500 y no queda ninguna fila", async () => {
    const sId = await nuevoStage();
    disco.carpeta = "/no-existe";

    const res = await subir(sId);

    expect(res.status).toBe(500);
    expect(await evidenciasDe(sId)).toHaveLength(0);
  });

  it("un insert que falla por otra cosa que el UNIQUE (stageId, sha256Hash) se relanza (500) y limpia lo subido", async () => {
    const sId = await nuevoStage();
    const antes = archivosEnDisco();
    const remove = vi.spyOn(storage, "remove");
    insertQueFalla(new Error("disco lleno"));

    const res = await subir(sId);

    expect(res.status).toBe(500);
    expect(res.body.code).not.toBe("EVIDENCE_ALREADY_IN_STAGE");
    expect(remove).toHaveBeenCalledTimes(1);
    expect(await evidenciasDe(sId)).toHaveLength(0);
    expect(archivosEnDisco()).toBe(antes);
  });

  it("un UNIQUE de otro índice no se confunde con el repetido: se relanza y es el 409 genérico", async () => {
    const sId = await nuevoStage();
    const antes = archivosEnDisco();
    const choque = Object.assign(new Error("UNIQUE constraint failed: Evidence.id"), {
      code: "SQLITE_CONSTRAINT_UNIQUE"
    });
    insertQueFalla(choque);

    const res = await subir(sId);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("RESOURCE_ALREADY_EXISTS");
    expect(await evidenciasDe(sId)).toHaveLength(0);
    expect(archivosEnDisco()).toBe(antes);
  });

  it("si limpiar el objeto ya subido falla, se registra y el pedido sigue fallando con su error original", async () => {
    const sId = await nuevoStage();
    const original = storage.put.bind(storage);
    vi.spyOn(storage, "put").mockImplementation(async (entrada) => {
      const g = await original(entrada);
      return { ...g, sha256: "0".repeat(64) };
    });
    vi.spyOn(storage, "remove").mockRejectedValue(new Error("R2 caído"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await subir(sId);

    expect(res.status).toBe(500);
    expect(log).toHaveBeenCalledWith("[upload] no se pudo limpiar", expect.any(Error));
    expect(await evidenciasDe(sId)).toHaveLength(0);
  });
});

describe("un cliente que corta con los archivos ya recibidos", () => {
  it("la evidencia entra igual, con su archivo, su acta y su anclaje", async () => {
    const sId = await nuevoStage();
    const archivo = pdf();
    const guardar = storage.put.bind(storage);
    let seguir!: () => void;
    const llego = new Promise<void>((avisar) => {
      vi.spyOn(storage, "put").mockImplementationOnce(async (entrada) => {
        const esperar = new Promise<void>((r) => {
          seguir = r;
        });
        avisar();
        await esperar;
        return guardar(entrada);
      });
    });

    const subida = await subidaPorPartes(sId);
    subida.pedido.write(
      campo("evidenceType", "document") +
        campo("category", "avance") +
        campo("signature", await firmaPara(miembro, sId, [archivo])) +
        cabeceraDelArchivo()
    );
    subida.pedido.write(archivo);
    subida.pedido.end(FIN);
    await llego;
    subida.pedido.destroy();
    await subida.cerrar();
    seguir();

    await vi.waitFor(
      async () => {
        const evento = await db
          .selectFrom("OnChainEvent")
          .select("id")
          .where("stageId", "=", sId)
          .where("eventType", "=", "EVIDENCE_ANCHOR")
          .execute();
        expect(evento).toHaveLength(1);
      },
      { timeout: 10_000 }
    );
    const [fila] = await db
      .selectFrom("Evidence")
      .select("storagePath")
      .where("stageId", "=", sId)
      .execute();
    expect(existsSync(fila!.storagePath)).toBe(true);
  });
});
