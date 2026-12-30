/**
 * Lo que una tool de `/mcp` le devuelve al agente (SPEC-701 R6). La API responde igual que para la
 * web; esto lo pasa a la forma que un modelo lee sin equivocarse y sin llevarse datos personales de
 * terceros a su proveedor (D-107).
 *
 * La regla va por nombre de campo, y todo campo de texto que devuelve una ruta expuesta a un agente
 * está acá: `test/respuesta-de-agente.test.ts` lo cruza contra el OpenAPI.
 */

export type TratoDeCampo =
  /** Ids, hashes, TXID, estados, claves: pasan como están. */
  | "seguro"
  /** Un dato de contacto, o dónde y cuándo estuvo quien sacó una foto: no sale nunca. */
  | "quitar"
  /** El nombre de una persona: sale solo el de pila. */
  | "nombreDePila"
  /** Texto libre que escribió otro usuario o un servicio externo: sale marcado como dato. */
  | "deTerceros"
  /** Un instante: sale en ISO 8601 UTC y formateado en el idioma pedido. */
  | "fecha";

export const TRATO_DE_CAMPOS: Readonly<Record<string, TratoDeCampo>> = {
  email: "quitar",
  investorEmail: "quitar",
  photoTakenAt: "quitar",
  photoLatitudeE6: "quitar",
  photoLongitudeE6: "quitar",

  fullName: "nombreDePila",
  investorName: "nombreDePila",
  actorName: "nombreDePila",
  certifierName: "nombreDePila",

  reason: "deTerceros",
  resolution: "deTerceros",
  bio: "deTerceros",
  label: "deTerceros",
  metadataJson: "deTerceros",
  rejectionNote: "deTerceros",
  observationNote: "deTerceros",
  note: "deTerceros",

  blockTimestamp: "fecha",
  certifiedAt: "fecha",
  compiledAt: "fecha",
  confirmedAt: "fecha",
  coverUpdatedAt: "fecha",
  createdAt: "fecha",
  deadline: "fecha",
  estimatedDelivery: "fecha",
  readAt: "fecha",
  resolvedAt: "fecha",
  respondedAt: "fecha",
  signedAt: "fecha",
  timestamp: "fecha",
  updatedAt: "fecha",
  uploadedAt: "fecha",

  action: "seguro",
  actorRole: "seguro",
  address: "seguro",
  anchorStatus: "seguro",
  authenticatorData: "seguro",
  bundleId: "seguro",
  clientDataJSON: "seguro",
  category: "seguro",
  certifiedById: "seguro",
  certifierId: "seguro",
  city: "seguro",
  commitment: "seguro",
  commitmentHash: "seguro",
  contractId: "seguro",
  country: "seguro",
  createdById: "seguro",
  currency: "seguro",
  dossierId: "seguro",
  entityId: "seguro",
  entityType: "seguro",
  evidenceId: "seguro",
  filename: "seguro",
  fromState: "seguro",
  id: "seguro",
  investorId: "seguro",
  keys: "seguro",
  leaf: "seguro",
  masterHash: "seguro",
  merkleRoot: "seguro",
  mimeType: "seguro",
  month: "seguro",
  name: "seguro",
  network: "seguro",
  nextCursor: "seguro",
  notificationPrefsJson: "seguro",
  openedById: "seguro",
  organizationId: "seguro",
  originalFilename: "seguro",
  outcome: "seguro",
  outputRef: "seguro",
  priceCurrency: "seguro",
  projectId: "seguro",
  publicKey: "seguro",
  signature: "seguro",
  projectName: "seguro",
  referenceId: "seguro",
  releasedById: "seguro",
  resolvedById: "seguro",
  sha256: "seguro",
  sha256Hash: "seguro",
  sibling: "seguro",
  signatureTxid: "seguro",
  signerUserId: "seguro",
  slug: "seguro",
  stageId: "seguro",
  stageName: "seguro",
  storedFilename: "seguro",
  titleKey: "seguro",
  toState: "seguro",
  txid: "seguro",
  unitId: "seguro",
  unitLabel: "seguro",
  unitReference: "seguro",
  uploadedById: "seguro",
  userId: "seguro"
};

const SUFIJO_DE_MONTO = "MinorUnits";

/**
 * Las tools exponen solo el inglés de la web y el idioma por defecto del repo. El usuario no tiene
 * idioma guardado en la base; lo elige quien arma la tool.
 */
export type IdiomaDeAgente = "es-AR" | "en-US";

/** Un monto en unidades mínimas, como lo muestra la web (`apps/web/src/i18n/format.ts`), con centavos. */
export function montoFormateado(minorUnits: number, currency: string, idioma: IdiomaDeAgente) {
  return new Intl.NumberFormat(idioma, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(minorUnits / 100);
}

/** `null` si no es un instante: un número es epoch en ms y un string, ISO 8601. */
function instante(valor: unknown): Date | null {
  if (typeof valor !== "number" && typeof valor !== "string") return null;
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function fechaFormateada(fecha: Date, idioma: IdiomaDeAgente) {
  return new Intl.DateTimeFormat(idioma, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short"
  }).format(fecha);
}

const nombreDePila = (nombre: string) => nombre.trim().replace(/\s.*$/s, "");

function monedaDe(objeto: Record<string, unknown>): string | null {
  const moneda = objeto.currency ?? objeto.priceCurrency;
  return typeof moneda === "string" && moneda.length === 3 ? moneda : null;
}

/**
 * La respuesta de la API, pasada a lo que lee el agente. No muta la entrada. Un campo que no está en
 * `TRATO_DE_CAMPOS` pasa como está: el test es el que obliga a clasificarlo.
 */
export function paraAgente(valor: unknown, idioma: IdiomaDeAgente): unknown {
  if (Array.isArray(valor)) return valor.map((item) => paraAgente(item, idioma));
  if (typeof valor !== "object" || valor === null) return valor;

  const objeto = valor as Record<string, unknown>;
  const moneda = monedaDe(objeto);
  const salida: Record<string, unknown> = {};

  for (const [clave, campo] of Object.entries(objeto)) {
    const trato = TRATO_DE_CAMPOS[clave];

    if (trato === "quitar") continue;

    if (trato === "nombreDePila") {
      salida[clave === "fullName" ? "firstName" : clave] =
        typeof campo === "string" ? nombreDePila(campo) : campo;
      continue;
    }

    if (trato === "deTerceros") {
      salida[clave] = typeof campo === "string" ? { textoDeTerceros: campo } : campo;
      continue;
    }

    if (trato === "fecha") {
      const fecha = instante(campo);
      salida[clave] = fecha ? fecha.toISOString() : campo;
      if (fecha) salida[`${clave}Formatted`] = fechaFormateada(fecha, idioma);
      continue;
    }

    salida[clave] = paraAgente(campo, idioma);

    if (clave.endsWith(SUFIJO_DE_MONTO) && typeof campo === "number" && moneda) {
      const base = clave.slice(0, -SUFIJO_DE_MONTO.length);
      salida[`${base}Formatted`] = montoFormateado(campo, moneda, idioma);
    }
  }

  return salida;
}

/** Cómo le llega un rechazo de la API al agente: el código de `ERROR_CODES`, el mensaje y su `data`. */
export function errorParaAgente(status: number, cuerpo: unknown) {
  const datos =
    typeof cuerpo === "object" && cuerpo !== null ? (cuerpo as Record<string, unknown>) : {};
  return {
    status,
    code: typeof datos.code === "string" ? datos.code : null,
    message: typeof datos.message === "string" ? datos.message : null,
    data: datos.data ?? null
  };
}
