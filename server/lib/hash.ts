export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomToken(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomOtpCode(): string {
  // v6.071 - a cryptographically random 6-digit code (was Math.random, which is predictable)
  const arr = new Uint32Array(1);
  let n = 0;
  do {
    crypto.getRandomValues(arr);
    n = arr[0];
  } while (n >= 4_293_000_000); // no modulo bias: 4_293_000_000 is a multiple of 900000
  return String(100000 + (n % 900000));
}
