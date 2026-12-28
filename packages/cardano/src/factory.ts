import type { Network } from "@lucid-evolution/lucid";
import type { LedgerStore } from "./ledger";
import { ANCHOR_MODES, AnchorConfigError, type AnchorMode, type AnchorPort } from "./port";
import type { LucidAnchorAdapter, ReferenceScriptPublication } from "./real";
import { SimulatedAnchorAdapter } from "./simulated";

export const REDES_PERMITIDAS = ["Mainnet", "Preprod", "Preview", "Custom"] as const;
export type RedPermitida = (typeof REDES_PERMITIDAS)[number];

const BLOCKFROST_URL: Record<string, string> = {
  Mainnet: "https://cardano-mainnet.blockfrost.io/api/v0",
  Preprod: "https://cardano-preprod.blockfrost.io/api/v0",
  Preview: "https://cardano-preview.blockfrost.io/api/v0"
};

// Blockfrost cierra (Preprod el 2026-12-30, mainnet el 2027-01-31): Koios, sin clave, es la otra
// fuente. Lucid trae su provider; solo cambian la URL y la consulta de la hora de confirmación.
const KOIOS_URL: Record<string, string> = {
  Mainnet: "https://api.koios.rest/api/v1",
  Preprod: "https://preprod.koios.rest/api/v1",
  Preview: "https://preview.koios.rest/api/v1"
};

export const PROVEEDORES = ["blockfrost", "koios"] as const;
export type Proveedor = (typeof PROVEEDORES)[number];

export interface AnchorPortOptions {
  mode?: string | undefined;
  store?: LedgerStore | undefined;
  blockfrostApiKey?: string | undefined;
  privateKey?: string | undefined;
  network?: string | undefined;
  blockfrostUrl?: string | undefined;
  provider?: string | undefined;
}

function requerida(valor: string | undefined, nombre: string): string {
  const limpio = valor?.trim();
  if (!limpio) {
    throw new AnchorConfigError(`ANCHOR_MODE=real exige ${nombre}, y no está definida`);
  }
  return limpio;
}

function validarRed(valor: string | undefined): RedPermitida {
  const network = (valor ?? "Preprod") as RedPermitida;
  if (!REDES_PERMITIDAS.includes(network)) {
    throw new AnchorConfigError(
      `CARDANO_NETWORK="${network}" no está permitida. Valores posibles: ` +
        `${REDES_PERMITIDAS.join(" | ")}.`
    );
  }
  return network;
}

function urlDeBlockfrost(explicita: string | undefined, network: RedPermitida): string {
  const url = explicita?.trim() || BLOCKFROST_URL[network];
  if (!url) {
    throw new AnchorConfigError(
      `No hay URL de Blockfrost para la red "${network}". Pasá blockfrostUrl explícita.`
    );
  }
  return url;
}

function validarProveedor(valor: string | undefined): Proveedor {
  const proveedor = (valor ?? "blockfrost") as Proveedor;
  if (!PROVEEDORES.includes(proveedor)) {
    throw new AnchorConfigError(
      `CARDANO_PROVIDER="${proveedor}" no existe. Valores posibles: ${PROVEEDORES.join(" | ")}.`
    );
  }
  return proveedor;
}

function urlDeKoios(network: RedPermitida): string {
  const url = KOIOS_URL[network];
  if (!url) throw new AnchorConfigError(`No hay URL de Koios para la red "${network}".`);
  return url;
}

export async function createAnchorPort(options: AnchorPortOptions): Promise<AnchorPort> {
  const mode = (options.mode ?? "simulated") as AnchorMode;

  if (!ANCHOR_MODES.includes(mode)) {
    throw new AnchorConfigError(
      `ANCHOR_MODE inválido: "${mode}". Valores posibles: ${ANCHOR_MODES.join(" | ")}`
    );
  }

  if (mode === "simulated") {
    return new SimulatedAnchorAdapter(options.store ? { store: options.store } : {});
  }

  return crearAdaptadorReal(options);
}

async function crearAdaptadorReal(options: AnchorPortOptions): Promise<LucidAnchorAdapter> {
  const network = validarRed(options.network);
  const fuente =
    validarProveedor(options.provider) === "koios"
      ? { koios: { url: urlDeKoios(network) } }
      : {
          blockfrost: {
            url: urlDeBlockfrost(options.blockfrostUrl, network),
            apiKey: requerida(options.blockfrostApiKey, "BLOCKFROST_API_KEY")
          }
        };
  const privateKey = requerida(options.privateKey, "SERVICE_WALLET_PRIVATE_KEY");

  // Perezoso y después de validar: Lucid cuesta ~2 s y ~120 MB, y `simulated`/`disabled` no lo usan.
  const [{ Blockfrost, Koios, Lucid }, { LucidAnchorAdapter }] = await Promise.all([
    import("@lucid-evolution/lucid"),
    import("./real.js")
  ]);

  const provider =
    "koios" in fuente
      ? new Koios(fuente.koios.url)
      : new Blockfrost(fuente.blockfrost.url, fuente.blockfrost.apiKey);
  const lucid = await Lucid(provider, network as Network);
  lucid.selectWallet.fromPrivateKey(privateKey);

  return LucidAnchorAdapter.create({ lucid, network: network as Network, ...fuente });
}

/** Publica el validador de cada versión que falte; la que ya está no gasta nada (D-083, D-112). */
export async function publicarReferenceScript(options: AnchorPortOptions): Promise<{
  walletAddress: string;
  publicaciones: Array<ReferenceScriptPublication & { scriptAddress: string }>;
}> {
  const adaptador = await crearAdaptadorReal(options);
  const v1 = await adaptador.publishReferenceScript("v1");
  const v2 = await adaptador.publishReferenceScript("v2");

  return {
    walletAddress: adaptador.walletAddress,
    publicaciones: [
      { ...v1, scriptAddress: adaptador.address },
      { ...v2, scriptAddress: adaptador.addressV2 }
    ]
  };
}
