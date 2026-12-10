import { publicarReferenceScript } from "../dist/index.js";

const red = process.env.CARDANO_NETWORK?.trim() || "Preprod";

try {
  const { walletAddress, publicaciones } = await publicarReferenceScript({
    mode: "real",
    provider: process.env.CARDANO_PROVIDER,
    blockfrostApiKey: process.env.BLOCKFROST_API_KEY,
    privateKey: process.env.SERVICE_WALLET_PRIVATE_KEY,
    network: red,
    blockfrostUrl: process.env.BLOCKFROST_URL
  });

  console.log(`Wallet → ${walletAddress}\n`);

  for (const p of publicaciones) {
    const ada = (Number(p.lovelace) / 1_000_000).toFixed(6);
    console.log(
      p.txid === null
        ? `${p.version}: YA estaba publicado en ${red}. No se gastó nada.`
        : `${p.version}: publicado como reference script en ${red}.\n  transacción → ${p.txid}`
    );
    console.log(`  UTxO        → ${p.outputRef}`);
    console.log(`  inmovilizado→ ${ada} ADA (el mínimo del UTxO, no es valor)`);
    console.log(`  script      → ${p.scriptAddress}\n`);
  }

  if (publicaciones.some((p) => p.txid !== null)) {
    console.log("Falta un paso: esperá el bloque y REINICIÁ la API.");
    console.log("El reference script se descubre al arrancar; hasta entonces");
    console.log("la instancia desplegada sigue adjuntando el validador entero.");
  }
} catch (error) {
  console.error(`No se pudo publicar el reference script: ${error.message}`);
  process.exit(1);
}
