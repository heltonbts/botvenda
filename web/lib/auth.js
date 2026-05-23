// Sessao single-admin: cookie assinado com HMAC-SHA256 (Web Crypto, roda
// tanto no middleware edge quanto nas route handlers node).
const COOKIE = "ud_session";
const MAX_AGE = 7 * 24 * 60 * 60; // 7 dias

const enc = new TextEncoder();

function b64url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromB64url(str) {
  return Buffer.from(str.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

async function hmac(data) {
  const secret = process.env.SESSION_SECRET || "dev-secret-troque-em-prod";
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return b64url(new Uint8Array(sig));
}

export async function createToken(user) {
  const payload = b64url(
    enc.encode(JSON.stringify({ u: user, exp: Date.now() + MAX_AGE * 1000 }))
  );
  const sig = await hmac(payload);
  return `${payload}.${sig}`;
}

export async function verifyToken(token) {
  if (!token || !token.includes(".")) return false;
  const [payload, sig] = token.split(".");
  if ((await hmac(payload)) !== sig) return false;
  try {
    const data = JSON.parse(fromB64url(payload).toString("utf8"));
    return data.exp > Date.now();
  } catch {
    return false;
  }
}

export const COOKIE_NAME = COOKIE;
export const COOKIE_MAX_AGE = MAX_AGE;
