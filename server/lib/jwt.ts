import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../env.js";

export interface AuthTokenPayload {
  sub: string; // user id
  email: string;
  role: string;
  // v6.074 — fingerprint of the password the token was issued for (see passwordFingerprint). Tokens without it are older than 6.074.
  pv?: string;
  // v6.130 — the single-device session id of an ordinary user (users.session_sid) and whether "stay signed in" was chosen (1/0)
  sid?: string;
  rm?: 0 | 1;
  // v6.134/6.135 — 1 on every token of an administrator / merchant / advertiser: it lives until a 24:00 (the next one, or the one after it when made in the last hour of the day), see lib/sessionPolicy.ts
  dl?: 1;
  // set by jsonwebtoken when it signs / verifies
  iat?: number;
  exp?: number;
}

const EXPIRES_IN = "30d";

/**
 * v6.074 — the first 16 hex characters of SHA-256 of the stored password hash (an empty text when the account has no password).
 * The token carries it; getUserFromRequest compares it with the one the database gives (middleware/auth.ts computes the very
 * same value in SQL), so a token stops working the moment the password of its account changes.
 */
export function passwordFingerprint(passwordHash: string | null | undefined): string {
  return createHash("sha256").update(passwordHash ?? "", "utf8").digest("hex").slice(0, 16);
}

// v6.130 — `expiresIn` (e.g. "3600s", "90d"): the lifetime depends on who signs in (see lib/sessionPolicy.ts)
export function signToken(payload: AuthTokenPayload, expiresIn: string = EXPIRES_IN): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: expiresIn as never });
}

export function verifyToken(token: string): AuthTokenPayload | null {
  try {
    return jwt.verify(token, env.JWT_SECRET) as AuthTokenPayload;
  } catch {
    return null;
  }
}
