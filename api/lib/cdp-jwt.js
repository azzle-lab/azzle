/**
 * CDP API JWT (REST auth) with node:crypto only, so the opt-in CDP x402 path needs no heavy SDK.
 * Same token shape as @coinbase/cdp-sdk generateJwt: header { alg, kid, typ: "JWT", nonce },
 * claims { sub: apiKeyId, iss: "cdp", uris: ["<METHOD> <host><path>"], iat, nbf, exp }.
 * Secret formats: PEM EC key (ES256) or base64 Ed25519 key of 64 bytes (EdDSA).
 */
import { createPrivateKey, randomBytes, sign } from "node:crypto";

const b64url = (input) => Buffer.from(input).toString("base64url");

function loadKey(apiKeySecret) {
  const secret = String(apiKeySecret).trim().replace(/\\n/g, "\n");
  if (secret.includes("-----BEGIN")) {
    return { alg: "ES256", key: createPrivateKey(secret) };
  }
  const raw = Buffer.from(secret, "base64");
  if (raw.length !== 64) throw new Error("CDP_API_KEY_SECRET must be a PEM EC key or a base64 Ed25519 key");
  const key = createPrivateKey({
    key: { kty: "OKP", crv: "Ed25519", d: raw.subarray(0, 32).toString("base64url"), x: raw.subarray(32).toString("base64url") },
    format: "jwk",
  });
  return { alg: "EdDSA", key };
}

export function generateCdpJwt({ apiKeyId, apiKeySecret, requestMethod, requestHost, requestPath, expiresIn = 120, now = Math.floor(Date.now() / 1000) }) {
  if (!apiKeyId) throw new Error("CDP_API_KEY_ID is required");
  if (!apiKeySecret) throw new Error("CDP_API_KEY_SECRET is required");
  const { alg, key } = loadKey(apiKeySecret);
  const header = { alg, kid: apiKeyId, typ: "JWT", nonce: randomBytes(16).toString("hex") };
  const claims = {
    sub: apiKeyId,
    iss: "cdp",
    uris: [`${requestMethod} ${requestHost}${requestPath}`],
    iat: now,
    nbf: now,
    exp: now + expiresIn,
  };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = alg === "ES256"
    ? sign("sha256", Buffer.from(signingInput), { key, dsaEncoding: "ieee-p1363" })
    : sign(null, Buffer.from(signingInput), key);
  return `${signingInput}.${b64url(signature)}`;
}
