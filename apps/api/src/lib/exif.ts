/**
 * La hora y el GPS que una foto declara en su EXIF (SPEC-902 GM-2). Son editables: quien los muestra dice
 * "declarado por la foto". Lo que falta o está roto vuelve nulo; nunca tira.
 */
export interface DatosDeLaFoto {
  /** ISO 8601 con la hora del reloj de la cámara; lleva zona solo si la foto la declara. */
  photoTakenAt: string | null;
  photoLatitudeE6: number | null;
  photoLongitudeE6: number | null;
}

/** Un segmento EXIF de JPEG pesa 64 KB como máximo y va entre los primeros. */
export const EXIF_BYTES = 256 * 1024;

const SIN_DATOS: DatosDeLaFoto = {
  photoTakenAt: null,
  photoLatitudeE6: null,
  photoLongitudeE6: null
};

const EXIF_IFD = 0x8769;
const GPS_IFD = 0x8825;
const DATE_TIME_ORIGINAL = 0x9003;
const OFFSET_TIME_ORIGINAL = 0x9011;

/** Un offset que apunta afuera del archivo tira `RangeError`: es una foto sin ese dato. */
function siSePuede<T>(leer: () => T | null): T | null {
  try {
    return leer();
  } catch {
    return null;
  }
}

function tiffDeJpeg(foto: Buffer): Buffer | null {
  let pos = 2;
  while (foto.readUInt8(pos) === 0xff) {
    const marca = foto.readUInt8(pos + 1);
    const largo = foto.readUInt16BE(pos + 2);
    // Desde SOS vienen los píxeles.
    if (marca === 0xda || largo < 2) return null;
    const datos = foto.subarray(pos + 4, pos + 2 + largo);
    if (marca === 0xe1 && datos.toString("latin1", 0, 6) === "Exif\0\0") return datos.subarray(6);
    pos += 2 + largo;
  }
  return null;
}

function tiffDePng(foto: Buffer): Buffer | null {
  let pos = 8;
  while (pos < foto.length) {
    const largo = foto.readUInt32BE(pos);
    if (foto.toString("latin1", pos + 4, pos + 8) === "eXIf") {
      return foto.subarray(pos + 8, pos + 8 + largo);
    }
    pos += 12 + largo;
  }
  return null;
}

function lectorDe(tiff: Buffer) {
  const chico = tiff.toString("latin1", 0, 2) === "II";
  const u16 = (pos: number) => (chico ? tiff.readUInt16LE(pos) : tiff.readUInt16BE(pos));
  const u32 = (pos: number) => (chico ? tiff.readUInt32LE(pos) : tiff.readUInt32BE(pos));

  /** Dónde está la entrada de `tag` en el directorio que empieza en `ifd`. */
  const entrada = (ifd: number, tag: number): number | null => {
    const cuantas = u16(ifd);
    for (let i = 0; i < cuantas; i++) {
      const pos = ifd + 2 + i * 12;
      if (u16(pos) === tag) return pos;
    }
    return null;
  };

  return {
    primerIfd: () => u32(4),
    puntero: (ifd: number, tag: number) => {
      const pos = entrada(ifd, tag);
      return pos === null ? null : u32(pos + 8);
    },
    texto: (ifd: number, tag: number) => {
      const pos = entrada(ifd, tag);
      if (pos === null) return null;
      const largo = u32(pos + 4);
      const desde = largo <= 4 ? pos + 8 : u32(pos + 8);
      return tiff.toString("latin1", desde, desde + largo).replace(/\0.*$/s, "");
    },
    /** Grados, minutos y segundos, en grados. */
    grados: (ifd: number, tag: number) => {
      const pos = entrada(ifd, tag);
      if (pos === null) return null;
      const desde = u32(pos + 8);
      const parte = (i: number) => u32(desde + i * 8) / u32(desde + i * 8 + 4);
      return parte(0) + parte(1) / 60 + parte(2) / 3600;
    }
  };
}

type Lector = ReturnType<typeof lectorDe>;

function horaDeclarada(tiff: Lector): string | null {
  const exif = tiff.puntero(tiff.primerIfd(), EXIF_IFD);
  if (exif === null) return null;
  const partes = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)$/.exec(
    tiff.texto(exif, DATE_TIME_ORIGINAL) ?? ""
  );
  if (!partes) return null;

  const hora = `${partes[1]}-${partes[2]}-${partes[3]}T${partes[4]}`;
  const instante = new Date(`${hora}Z`);
  // Un 30 de febrero no es inválido para `Date`: lo corre al 2 de marzo.
  if (Number.isNaN(instante.getTime()) || instante.toISOString().slice(0, 19) !== hora) return null;

  const zona = siSePuede(() => tiff.texto(exif, OFFSET_TIME_ORIGINAL)) ?? "";
  return /^[+-](0\d|1[0-4]):[0-5]\d$/.test(zona) ? hora + zona : hora;
}

function coordenada(
  tiff: Lector,
  gps: number,
  tag: number,
  signos: Record<string, 1 | -1>,
  tope: number
): number | null {
  const signo = signos[tiff.texto(gps, tag) ?? ""];
  const grados = tiff.grados(gps, tag + 1);
  // `NaN` e infinito (un denominador en cero) tampoco pasan.
  if (!signo || grados === null || !(grados <= tope)) return null;
  return Math.round(grados * 1e6) * signo;
}

function gpsDeclarado(tiff: Lector): { latitud: number; longitud: number } | null {
  const gps = tiff.puntero(tiff.primerIfd(), GPS_IFD);
  if (gps === null) return null;
  const latitud = coordenada(tiff, gps, 1, { N: 1, S: -1 }, 90);
  const longitud = coordenada(tiff, gps, 3, { E: 1, W: -1 }, 180);
  if (latitud === null || longitud === null) return null;
  // Una cámara sin señal escribe 0,0.
  return latitud === 0 && longitud === 0 ? null : { latitud, longitud };
}

/** `cabecera` son los primeros `EXIF_BYTES` del archivo. */
export function datosDeLaFoto(cabecera: Buffer, mime: string): DatosDeLaFoto {
  const tiff = siSePuede(() =>
    mime === "image/jpeg" ? tiffDeJpeg(cabecera) : mime === "image/png" ? tiffDePng(cabecera) : null
  );
  if (!tiff) return SIN_DATOS;

  const lector = lectorDe(tiff);
  const gps = siSePuede(() => gpsDeclarado(lector));
  return {
    photoTakenAt: siSePuede(() => horaDeclarada(lector)),
    photoLatitudeE6: gps?.latitud ?? null,
    photoLongitudeE6: gps?.longitud ?? null
  };
}
