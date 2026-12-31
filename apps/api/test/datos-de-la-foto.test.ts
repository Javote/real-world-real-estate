import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app.js";
import { db } from "../src/lib/db.js";
import { FIXTURES } from "./global-setup.js";
import {
  EXIF_IFD,
  GPS_DE_LA_OBRA,
  GPS_IFD,
  HORA_DE_LA_OBRA,
  jpegCon,
  tiff
} from "./helpers/exif.js";
import { firmaPara } from "./helpers/passkey.js";
import { crearStageMinteado } from "./helpers/stages.js";

let token: string;
let projectId: string;
let stageId: string;

beforeAll(async () => {
  token = (await request(app).post("/api/v1/auth/login").send(FIXTURES.activo)).body.token;
  projectId = (
    await db
      .selectFrom("Project")
      .select("id")
      .where("slug", "=", FIXTURES.proyecto.slug)
      .executeTakeFirstOrThrow()
  ).id;
  const actor = await db
    .selectFrom("User")
    .select("id")
    .where("email", "=", FIXTURES.activo.email)
    .executeTakeFirstOrThrow();
  stageId = (
    await crearStageMinteado({
      projectId,
      name: "Etapa con fotos",
      sequenceOrder: 7_900_001,
      actorUserId: actor.id
    })
  ).id;
});

afterAll(async () => {
  await db.destroy();
});

describe("la hora y el GPS de la foto al subirla (GM-2a)", () => {
  it("se guardan si la foto los trae, y ninguna foto se rechaza por no traerlos", async () => {
    const exif = tiff({
      [EXIF_IFD]: { ifd: HORA_DE_LA_OBRA },
      [GPS_IFD]: { ifd: GPS_DE_LA_OBRA }
    });
    const archivos = [
      { nombre: "completa.jpg", mime: "image/jpeg", bytes: jpegCon(exif) },
      { nombre: "rota.jpg", mime: "image/jpeg", bytes: jpegCon(exif.subarray(0, 20)) },
      { nombre: "acta.pdf", mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF\n") }
    ];
    const pedido = request(app)
      .post(`/api/v1/developer/projects/${projectId}/stages/${stageId}/evidence`)
      .set("Authorization", `Bearer ${token}`)
      .field("evidenceType", "document")
      .field("category", "avance")
      .field(
        "signature",
        await firmaPara(
          token,
          stageId,
          archivos.map((a) => a.bytes)
        )
      );
    for (const a of archivos) {
      pedido.attach("file", a.bytes, { filename: a.nombre, contentType: a.mime });
    }
    const res = await pedido;

    expect(res.status).toBe(201);
    expect(res.body.rejected).toEqual([]);
    expect(
      await db
        .selectFrom("Evidence")
        .select(["originalFilename", "photoTakenAt", "photoLatitudeE6", "photoLongitudeE6"])
        .where("stageId", "=", stageId)
        .orderBy("originalFilename")
        .execute()
    ).toEqual([
      {
        originalFilename: "acta.pdf",
        photoTakenAt: null,
        photoLatitudeE6: null,
        photoLongitudeE6: null
      },
      {
        originalFilename: "completa.jpg",
        photoTakenAt: "2026-11-03T14:22:10",
        photoLatitudeE6: -34_603_611,
        photoLongitudeE6: -58_381_389
      },
      {
        originalFilename: "rota.jpg",
        photoTakenAt: null,
        photoLatitudeE6: null,
        photoLongitudeE6: null
      }
    ]);

    const etapa = await request(app)
      .get(`/api/v1/projects/${projectId}/stages/${stageId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(etapa.status).toBe(200);
    expect(
      etapa.body.evidences.find(
        (e: { originalFilename: string }) => e.originalFilename === "completa.jpg"
      )
    ).toMatchObject({
      photoTakenAt: "2026-11-03T14:22:10",
      photoLatitudeE6: -34_603_611,
      photoLongitudeE6: -58_381_389
    });

    const audit = await db.selectFrom("AuditLog").selectAll().execute();
    const publicado = JSON.stringify([res.body, audit]);
    expect(publicado).not.toContain("34603611");
    expect(publicado).not.toContain("2026-11-03T14:22:10");
  });
});
