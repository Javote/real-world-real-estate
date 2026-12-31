/** Lo que devuelve `signData` de una wallet del navegador (CIP-30), con la dirección que firmó, en hex. */
export interface FirmaDeWallet {
  address: string;
  signature: string;
  key: string;
}

/**
 * Quién firmó `mensaje` con una wallet del navegador: la clave de pago de su dirección y la dirección en
 * bech32. `null` si la firma no verifica, si es de otra red o si la dirección no es de una clave (un
 * script o una de stake no pueden firmar una transacción por esta persona).
 *
 * Nada de lo que llega es de confianza: Lucid tira ante un CBOR roto, y eso también es "no verifica".
 */
export async function verificarWallet(
  { address, signature, key }: FirmaDeWallet,
  mensaje: string,
  esMainnet: boolean
): Promise<{ keyHash: string; address: string } | null> {
  const { getAddressDetails, verifyData } = await import("@lucid-evolution/lucid");
  try {
    const { networkId, paymentCredential, address: direccion } = getAddressDetails(address);
    if (networkId !== (esMainnet ? 1 : 0) || paymentCredential?.type !== "Key") return null;
    const payload = Buffer.from(mensaje, "utf8").toString("hex");
    const { hash: keyHash } = paymentCredential;
    return verifyData(direccion.hex, keyHash, payload, { signature, key })
      ? { keyHash, address: direccion.bech32 }
      : null;
  } catch {
    return null;
  }
}
