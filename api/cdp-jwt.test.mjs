import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import test from "node:test";
import { generateCdpJwt } from "./lib/cdp-jwt.js";

const decodePart = (part) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
const input = { apiKeyId: "key-id-1", requestMethod: "POST", requestHost: "api.cdp.coinbase.com", requestPath: "/platform/v2/x402/verify" };

test("Ed25519 key: EdDSA JWT with CDP claims and a valid signature", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" });
  const secret = Buffer.concat([Buffer.from(jwk.d, "base64url"), Buffer.from(jwk.x, "base64url")]).toString("base64");
  const now = 1_800_000_000;
  const token = generateCdpJwt({ ...input, apiKeySecret: secret, now });
  const [h, c, s] = token.split(".");
  assert.deepEqual({ alg: decodePart(h).alg, kid: decodePart(h).kid, typ: decodePart(h).typ }, { alg: "EdDSA", kid: "key-id-1", typ: "JWT" });
  assert.match(decodePart(h).nonce, /^[a-f0-9]{32}$/);
  assert.deepEqual(decodePart(c), { sub: "key-id-1", iss: "cdp", uris: ["POST api.cdp.coinbase.com/platform/v2/x402/verify"], iat: now, nbf: now, exp: now + 120 });
  assert.ok(verify(null, Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, "base64url")));
});

test("PEM EC key: ES256 JWT with a valid ieee-p1363 signature", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const token = generateCdpJwt({ ...input, requestMethod: "GET", requestPath: "/platform/v2/x402/supported", apiKeySecret: pem });
  const [h, c, s] = token.split(".");
  assert.equal(decodePart(h).alg, "ES256");
  assert.equal(decodePart(c).uris[0], "GET api.cdp.coinbase.com/platform/v2/x402/supported");
  assert.ok(verify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
  // env vars often carry the PEM with literal \\n sequences
  const escaped = pem.trim().replace(/\n/g, "\\n");
  assert.equal(decodePart(generateCdpJwt({ ...input, apiKeySecret: escaped }).split(".")[0]).alg, "ES256");
});

test("rejects missing or malformed credentials", () => {
  const malformed = "not-a-key";
  assert.throws(() => generateCdpJwt({ ...input, apiKeyId: "", apiKeySecret: "x" }));
  assert.throws(() => generateCdpJwt({ ...input, apiKeySecret: "" }));
  assert.throws(() => generateCdpJwt({ ...input, apiKeySecret: malformed }));
});

test("matches @coinbase/cdp-sdk generateJwt claims when the SDK is installed", async (t) => {
  let sdk;
  try {
    sdk = await import("@coinbase/cdp-sdk/auth");
  } catch {
    t.skip("cdp-sdk not installed");
    return;
  }
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const theirs = await sdk.generateJwt({ apiKeyId: "key-id-1", apiKeySecret: pem, requestMethod: "POST", requestHost: "api.cdp.coinbase.com", requestPath: "/platform/v2/x402/verify" });
  const ours = generateCdpJwt({ ...input, apiKeySecret: pem });
  const strip = (token) => {
    const [h, c] = token.split(".").slice(0, 2).map(decodePart);
    delete h.nonce; delete c.iat; delete c.nbf; delete c.exp;
    return { h, c };
  };
  assert.deepEqual(strip(ours), strip(theirs));
});
