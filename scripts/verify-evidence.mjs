#!/usr/bin/env node
// Verifies a PropNexus evidence proof without PropNexus: Node, the file and the proof you were given.
//
//   node scripts/verify-evidence.mjs <proof.json> <file> [--network preprod|mainnet]
//
// <proof.json> is the response of GET /api/v1/evidence/{bundleId}/proof/{fileHash}. With --network it
// also reads the anchoring transaction from Koios, a public Cardano API. It shares no code with the app
// on purpose: it is a second implementation of the same rules.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

const MESSAGE_VERSION = "propnexus/evidencia/v1";
const METADATA_LABEL = "1904";
const KOIOS = {
  preprod: "https://preprod.koios.rest/api/v1",
  mainnet: "https://api.koios.rest/api/v1"
};

const sha256 = (data) => createHash("sha256").update(data).digest();
const hex = (data) => sha256(data).toString("hex");
const fromB64 = (text) => Buffer.from(text, "base64url");

/** The COSE key of a passkey: a CBOR map of integers to integers or byte strings. */
function readCoseKey(bytes) {
  let at = 0;
  const head = () => {
    const byte = bytes[at++];
    let size = byte & 31;
    if (size === 24) size = bytes[at++];
    else if (size === 25) {
      size = bytes.readUInt16BE(at);
      at += 2;
    } else if (size > 25) throw new Error("Unsupported public key encoding");
    return [byte >> 5, size];
  };
  const value = () => {
    const [type, size] = head();
    if (type === 0) return size;
    if (type === 1) return -1 - size;
    if (type !== 2) throw new Error("Unsupported public key encoding");
    at += size;
    return bytes.subarray(at - size, at);
  };
  const [type, entries] = head();
  if (type !== 5) throw new Error("The public key is not a COSE key");
  const key = new Map();
  for (let i = 0; i < entries; i++) {
    const name = value();
    key.set(name, value());
  }
  return key;
}

/** ES256, EdDSA and RS256: the three algorithms the app accepts when a passkey is registered. */
function publicKeyOf(cose) {
  const part = (name) => cose.get(name).toString("base64url");
  const jwk = {
    [-7]: () => ({ kty: "EC", crv: "P-256", x: part(-2), y: part(-3) }),
    [-8]: () => ({ kty: "OKP", crv: "Ed25519", x: part(-2) }),
    [-257]: () => ({ kty: "RSA", n: part(-1), e: part(-2) })
  }[cose.get(3)];
  if (!jwk) throw new Error(`Unsupported signature algorithm: ${cose.get(3)}`);
  return createPublicKey({ key: jwk(), format: "jwk" });
}

const results = [];
const check = (name, ok) => {
  results.push(ok);
  console.log(`${ok ? "OK  " : "FAIL"}  ${name}`);
};

const [proofPath, filePath, flag, network] = process.argv.slice(2);
if (!proofPath || !filePath || (flag && (flag !== "--network" || !KOIOS[network]))) {
  console.error("Usage: verify-evidence.mjs <proof.json> <file> [--network preprod|mainnet]");
  process.exit(2);
}
const proof = JSON.parse(readFileSync(proofPath, "utf8"));
const fileHash = hex(readFileSync(filePath));

check("The file is the one in the proof (SHA-256)", fileHash === proof.leaf);

const root = proof.proof.reduce(
  (node, { sibling, position }) =>
    hex(Buffer.from(position === "right" ? node + sibling : sibling + node, "hex")),
  fileHash
);
check("The file belongs to the evidence bundle (Merkle path)", root === proof.merkleRoot);

const { signature } = proof;
if (signature) {
  const clientDataJSON = fromB64(signature.clientDataJSON);
  const authenticatorData = fromB64(signature.authenticatorData);
  const clientData = JSON.parse(clientDataJSON);
  const message = [MESSAGE_VERSION, signature.stageId, ...signature.fileHashes].join("\n");
  const labels = new URL(clientData.origin).hostname.split(".");
  const cose = readCoseKey(fromB64(signature.publicKey));

  check("The signed batch includes this file", signature.fileHashes.includes(fileHash));
  check(
    "What was signed is this stage and this batch of files",
    clientData.type === "webauthn.get" &&
      clientData.challenge === sha256(message).toString("base64url")
  );
  check(
    "The passkey was used on the site it was created for",
    labels.some((_, i) =>
      sha256(labels.slice(i).join(".")).equals(authenticatorData.subarray(0, 32))
    )
  );
  check("The device verified its user (biometrics or PIN)", (authenticatorData[32] & 4) === 4);
  check(
    "The signature matches the passkey",
    verify(
      cose.get(3) === -8 ? null : "sha256",
      Buffer.concat([authenticatorData, sha256(clientDataJSON)]),
      publicKeyOf(cose),
      fromB64(signature.signature)
    )
  );
  console.log(
    `      Signed on ${clientData.origin}; PropNexus recorded it at ${signature.signedAt}`
  );
} else {
  console.log("--    This proof carries no verifiable signature");
}

if (!proof.txid) {
  console.log("--    Not anchored yet: there is no transaction to check");
} else if (network) {
  const response = await fetch(`${KOIOS[network]}/tx_metadata`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ _tx_hashes: [proof.txid] })
  });
  if (!response.ok) throw new Error(`Koios answered ${response.status}`);
  const [transaction] = await response.json();
  check(
    `Transaction ${proof.txid} anchors this bundle on ${network}`,
    transaction?.metadata?.[METADATA_LABEL]?.h === proof.merkleRoot
  );
} else {
  console.log(`--    Anchor not checked: look up ${proof.txid}, or add --network`);
}

console.log(
  "\nThis does not prove whose passkey it is (PropNexus links it to a user) nor that the content is true."
);
process.exit(results.every(Boolean) ? 0 : 1);
