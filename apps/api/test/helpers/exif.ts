type Valor = { texto: string } | { racionales: [number, number][] } | { ifd: Entradas };
type Entradas = Record<number, Valor>;

const TIPO = { texto: 2, racionales: 5, ifd: 4 };

/** Un TIFF con los tags que se le pasan, en el orden de bytes pedido. */
export function tiff(entradas: Entradas, orden: "II" | "MM" = "II"): Buffer {
  const u16 = (n: number) => {
    const b = Buffer.alloc(2);
    orden === "II" ? b.writeUInt16LE(n) : b.writeUInt16BE(n);
    return b;
  };
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    orden === "II" ? b.writeUInt32LE(n) : b.writeUInt32BE(n);
    return b;
  };

  const directorio = (tags: Entradas, desde: number): Buffer => {
    const lista = Object.entries(tags);
    let libre = desde + 2 + lista.length * 12 + 4;
    const filas: Buffer[] = [];
    const datos: Buffer[] = [];
    const guardar = (b: Buffer) => {
      const donde = libre;
      datos.push(b);
      libre += b.length;
      return u32(donde);
    };
    for (const [tag, valor] of lista) {
      const [tipo, cuenta, dato] =
        "texto" in valor
          ? [TIPO.texto, valor.texto.length + 1, Buffer.from(`${valor.texto}\0`, "latin1")]
          : "racionales" in valor
            ? [
                TIPO.racionales,
                valor.racionales.length,
                Buffer.concat(valor.racionales.flat().map(u32))
              ]
            : [TIPO.ifd, 1, directorio(valor.ifd, libre)];
      const adentro = tipo !== TIPO.ifd && dato.length <= 4;
      filas.push(
        u16(Number(tag)),
        u16(tipo),
        u32(cuenta),
        adentro ? Buffer.concat([dato, Buffer.alloc(4 - dato.length)]) : guardar(dato)
      );
    }
    return Buffer.concat([u16(lista.length), ...filas, u32(0), ...datos]);
  };

  return Buffer.concat([Buffer.from(orden), u16(42), u32(8), directorio(entradas, 8)]);
}

const segmento = (marca: number, datos: Buffer) => {
  const cabeza = Buffer.from([0xff, marca, 0, 0]);
  cabeza.writeUInt16BE(datos.length + 2, 2);
  return Buffer.concat([cabeza, datos]);
};

export const jpegCon = (exif: Buffer) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segmento(0xe0, Buffer.from("JFIF\0")),
    segmento(0xe1, Buffer.concat([Buffer.from("Exif\0\0"), exif])),
    segmento(0xda, Buffer.alloc(4))
  ]);

const chunk = (tipo: string, datos: Buffer) => {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  return Buffer.concat([largo, Buffer.from(tipo), datos, Buffer.alloc(4)]);
};

export const pngCon = (exif: Buffer | null) =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.alloc(13)),
    ...(exif ? [chunk("eXIf", exif)] : []),
    chunk("IEND", Buffer.alloc(0))
  ]);

export const EXIF_IFD = 0x8769;
export const GPS_IFD = 0x8825;

/** Grados, minutos y segundos, como los escribe un teléfono. */
export const gms = (g: number, m: number, s: number) => ({
  racionales: [
    [g, 1],
    [m, 1],
    [s * 100, 100]
  ] as [number, number][]
});

/** El Obelisco, el 3 de noviembre de 2026 a las 14:22:10. */
export const GPS_DE_LA_OBRA = {
  1: { texto: "S" },
  2: gms(34, 36, 13),
  3: { texto: "W" },
  4: gms(58, 22, 53)
};
export const HORA_DE_LA_OBRA = { 36867: { texto: "2026:11:03 14:22:10" } };
