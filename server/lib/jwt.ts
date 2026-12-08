import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../env.js";

export interface AuthTokenPayload {
  sub: string; // user id
  email: string;
  role: string;
  // v6.074 — fingerprint of the password the token was issued for (see passwordFingerprint). Tokens without it are older than 6.074.
  pv?: string;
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

export function signToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: EXPIRES_IN });
}

export function verifyToken(token: string): AuthTokenPayload | null {
  try {
    return jwt.verify(token, env.JWT_SECRET) as AuthTokenPayload;
  } catch {
    return null;
  }
}
