import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";
import { sql } from "../db.js";
import { env } from "../env.js";
import { tablesSecured, enableRls } from "./rls.js";

// v6.012 — Web Push (RFC 8030 + 8291 aes128gcm + 8292 VAPID), written with node:crypto only (no extra package):
// the way a "the race is paused" message reaches a phone whose screen is locked. The page cannot listen then, the
// push service wakes the service worker (public/sw.js) which shows the notification with a long vibration.
//
// Tables are created on first use (CREATE TABLE IF NOT EXISTS, nothing to apply by hand):
//   push_config        — the VAPID key pair of this installation (made once, on the first request for it)
//   push_subscriptions — one row per device (endpoint) of a user

const b64u = (b: Buffer | Uint8Array): string => Buffer.from(b).toString("base64url");
const fromB64u = (s: string): Buffer => Buffer.from(s, "base64url");

export interface PushSubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidKeys {
  publicKey: string; // base64url, uncompressed P-256 point (65 bytes)
  privateKey: string; // base64url, the 32 bytes of the private scalar
}

// HKDF (RFC 5869) with SHA-256 for outputs of up to 32 bytes: one block
function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  return createHmac("sha256", prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, length);
}

/**
 * RFC 8291 "aes128gcm" body for one push message: header (salt, record size, key id = our public key) + the single
 * encrypted record. `fixed` (private key + salt) is only for the test with the vector of the RFC.
 */
export function encryptPayload(
  uaPublic: Buffer,
  authSecret: Buffer,
  plaintext: Buffer,
  fixed?: { asPrivate: Buffer; salt: Buffer },
): Buffer {
  const ecdh = createECDH("prime256v1");
  if (fixed) ecdh.setPrivateKey(fixed.asPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(uaPublic);
  const salt = fixed ? fixed.salt : randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "latin1"), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, secret, keyInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0", "latin1"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0", "latin1"), 12);
  const padded = Buffer.concat([plaintext, Buffer.from([2])]); // 0x02 = the last record
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.concat([salt, Buffer.from([0, 0, 0x10, 0]), Buffer.from([asPublic.length]), asPublic]);
  return Buffer.concat([header, encrypted]);
}

/** RFC 8292: the "Authorization: vapid t=<jwt>, k=<public key>" value for the push service of `endpoint`. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, nowMs = Date.now()): string {
  const pub = fromB64u(keys.publicKey);
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: b64u(pub.subarray(1, 33)),
    y: b64u(pub.subarray(33, 65)),
    d: keys.privateKey,
  };
  const head = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(
    Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject })),
  );
  const data = `${head}.${claims}`;
  const signature = sign("sha256", Buffer.from(data), { key: createPrivateKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" });
  return `vapid t=${data}.${b64u(signature)}, k=${keys.publicKey}`;
}

export function generateVapidKeys(): VapidKeys {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

export function vapidSubject(): string {
  const base = String(env.PUBLIC_APP_URL || "");
  return /^https:\/\//i.test(base) ? base.replace(/\/+$/, "") : "mailto:noreply@catchcount.app";
}

/** Sends one message. Returns the HTTP status of the push service (201 = accepted, 404/410 = the device is gone). */
export async function sendWebPush(sub: PushSubscriptionRow, message: unknown, keys: VapidKeys): Promise<number> {
  const body = encryptPayload(fromB64u(sub.p256dh), fromB64u(sub.auth), Buffer.from(JSON.stringify(message), "utf8"));
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: vapidAuthorization(sub.endpoint, keys, vapidSubject()),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "3600",
      Urgency: "high",
    },
    // a Buffer is a valid body; the cast only keeps old / new @types/node typings of fetch from disagreeing
    body: body as unknown as ArrayBuffer,
  });
  return res.status;
}

let tablesEnsured = false;
export async function ensurePushTables(): Promise<void> {
  if (tablesEnsured) return;
  // v6.072 — already in place (the normal case): nothing is run, see lib/rls.ts
  if (await tablesSecured(["push_config", "push_subscriptions"]).catch(() => false)) {
    tablesEnsured = true;
    return;
  }
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS push_config (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      public_key TEXT NOT NULL,
      private_key TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id)`);
  // v6.071 — Row Level Security like every other table (the app connects as the owner of the tables and is exempt; this only closes
  // the automatic API of Supabase to them - push_config holds the private key of the notifications)
  await enableRls(["push_config", "push_subscriptions"], "webPush");
  tablesEnsured = true;
}

/** The VAPID key pair of this installation: made on the first call, the same one afterwards. */
export async function getVapidKeys(): Promise<VapidKeys> {
  await ensurePushTables();
  const read = async () =>
    (await sql<{ public_key: string; private_key: string }[]>`SELECT public_key, private_key FROM push_config WHERE id = 1`)[0];
  let row = await read();
  if (!row) {
    const keys = generateVapidKeys();
    // two first requests at once: the second insert does nothing and both read the same row
    await sql`INSERT INTO push_config (id, public_key, private_key) VALUES (1, ${keys.publicKey}, ${keys.privateKey}) ON CONFLICT (id) DO NOTHING`;
    row = await read();
  }
  return { publicKey: row.public_key, privateKey: row.private_key };
}
