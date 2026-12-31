import { describe, expect, it } from "vitest";
import { datosDeLaFoto } from "../src/lib/exif.js";
import {
  EXIF_IFD,
  GPS_DE_LA_OBRA,
  GPS_IFD,
  gms,
  HORA_DE_LA_OBRA,
  jpegCon,
  pngCon,
  tiff
} from "./helpers/exif.js";

const NADA = { photoTakenAt: null, photoLatitudeE6: null, photoLongitudeE6: null };
const DONDE = { photoLatitudeE6: -34_603_611, photoLongitudeE6: -58_381_389 };

const jpeg = (foto: Buffer) => datosDeLaFoto(foto, "image/jpeg");
const conGps = (gps: Record<number, { texto: string } | ReturnType<typeof gms>>) =>
  jpeg(jpegCon(tiff({ [GPS_IFD]: { ifd: { ...GPS_DE_LA_OBRA, ...gps } } })));
const conHora = (texto: string, zona?: string) =>
  jpeg(
    jpegCon(
      tiff({
        [EXIF_IFD]: { ifd: { 36867: { texto }, ...(zona ? { 36881: { texto: zona } } : {}) } }
      })
    )
  ).photoTakenAt;

describe("lo que la foto declara en su EXIF (GM-2)", () => {
  it.each(["II", "MM"] as const)("lee la hora y el GPS de un JPEG %s", (orden) => {
    const exif = tiff(
      { [EXIF_IFD]: { ifd: HORA_DE_LA_OBRA }, [GPS_IFD]: { ifd: GPS_DE_LA_OBRA } },
      orden
    );
    expect(jpeg(jpegCon(exif))).toEqual({ photoTakenAt: "2026-11-03T14:22:10", ...DONDE });
  });

  it("lee el chunk eXIf de un PNG, y un PNG sin él no declara nada", () => {
    const exif = tiff({ [GPS_IFD]: { ifd: GPS_DE_LA_OBRA } });
    expect(datosDeLaFoto(pngCon(exif), "image/png")).toEqual({ photoTakenAt: null, ...DONDE });
    expect(datosDeLaFoto(pngCon(null), "image/png")).toEqual(NADA);
  });

  it("al norte y al este, positivo", () => {
    expect(conGps({ 1: { texto: "N" }, 3: { texto: "E" } })).toMatchObject({
      photoLatitudeE6: 34_603_611,
      photoLongitudeE6: 58_381_389
    });
  });

  it("la zona va solo si la foto la declara bien", () => {
    expect(conHora("2026:11:03 14:22:10", "-03:00")).toBe("2026-11-03T14:22:10-03:00");
    expect(conHora("2026:11:03 14:22:10", "+99:00")).toBe("2026-11-03T14:22:10");
  });

  it.each(["0000:00:00 00:00:00", "2026:02:30 10:00:00", "2026:11:03 25:00:00", "ayer", "ay"])(
    "una hora imposible no se guarda: %s",
    (texto) => expect(conHora(texto)).toBeNull()
  );

  it.each([
    ["sin hemisferio", { 1: { texto: "" } }],
    ["latitud fuera de rango", { 2: gms(91, 0, 0) }],
    ["longitud fuera de rango", { 4: gms(181, 0, 0) }],
    [
      "un denominador en cero",
      {
        2: {
          racionales: [
            [0, 0],
            [0, 0],
            [0, 0]
          ] as [number, number][]
        }
      }
    ],
    ["0,0, lo que escribe una cámara sin señal", { 2: gms(0, 0, 0), 4: gms(0, 0, 0) }]
  ])("un GPS que no se puede leer no se guarda: %s", (_caso, gps) => {
    expect(conGps(gps)).toEqual(NADA);
  });

  it("un GPS sin coordenadas o un EXIF sin hora no declaran nada", () => {
    expect(jpeg(jpegCon(tiff({ [GPS_IFD]: { ifd: { 1: { texto: "S" } } } })))).toEqual(NADA);
    expect(jpeg(jpegCon(tiff({ [EXIF_IFD]: { ifd: {} } })))).toEqual(NADA);
  });

  it("un GPS roto no se lleva puesta la hora", () => {
    const exif = tiff({ [EXIF_IFD]: { ifd: HORA_DE_LA_OBRA }, [GPS_IFD]: { ifd: GPS_DE_LA_OBRA } });
    // El puntero de la segunda entrada, que es la del GPS.
    exif.writeUInt32LE(0xfffffff0, 8 + 2 + 12 + 8);
    expect(jpeg(jpegCon(exif))).toEqual({ ...NADA, photoTakenAt: "2026-11-03T14:22:10" });
  });

  it("un archivo cortado en cualquier byte no tira", () => {
    const foto = jpegCon(
      tiff({ [EXIF_IFD]: { ifd: HORA_DE_LA_OBRA }, [GPS_IFD]: { ifd: GPS_DE_LA_OBRA } })
    );
    for (let i = 0; i < foto.length; i++) expect(() => jpeg(foto.subarray(0, i))).not.toThrow();
  });

  it("sin EXIF, con un segmento roto o en un PDF, nada", () => {
    expect(jpeg(Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toEqual(NADA);
    expect(jpeg(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toEqual(NADA);
    expect(jpeg(Buffer.from([0xff, 0xd8, 0, 0]))).toEqual(NADA);
    expect(datosDeLaFoto(Buffer.from("%PDF-1.4"), "application/pdf")).toEqual(NADA);
  });
});
