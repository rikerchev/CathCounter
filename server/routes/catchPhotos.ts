import { sql } from "../db.js";
import { absoluteUrl } from "../lib/url.js";
import { env } from "../env.js";
import type { AuthUser } from "../middleware/auth.js";
import { gcPhotoId } from "../lib/photoGc.js";
import { isLimited, recordEvent } from "../lib/rateLimit.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// The client compresses every photo to roughly 100-150KB before it ever gets
// here (see src/lib/imageCompression.js) so a large number of catches still
// fit comfortably inside a free Supabase Postgres database. This cap is just
// a safety net against a client that skipped compression — not the target.
const MAX_BYTES = 2 * 1024 * 1024; // 2MB hard limit
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Stores catch photos directly in Postgres (BYTEA) instead of external
 * object storage — no S3/R2/B2 account needed, and everything lives inside
 * the same free Supabase database.
 *
 * POST   /api/catch-photos        body = raw image bytes, Content-Type set
 *                                  -> { file_url }  (absolute URL to GET below)
 * GET    /api/catch-photos/:id    -> the image bytes, with the original mime type
 * DELETE /api/catch-photos/:id    -> { deleted } — removes the photo ONLY if
 *                                  nothing references it (see lib/photoGc.ts).
 *                                  Safe for any logged-in user to call: a
 *                                  photo still in use by anyone is left alone.
 *                                  Used by the client right after uploading a
 *                                  photo for a catch that then gets deleted
 *                                  before that catch itself ever reaches the
 *                                  server (still a local-only "local_..." id)
 *                                  — the normal delete->GC hook in
 *                                  routes/entities.ts never runs for those,
 *                                  since the server never had the catch.
 */
export async function handleCatchPhotosRoute(
  req: Request,
  path: string[],
  user: AuthUser | null,
): Promise<Response> {
  const [id] = path;

  if (req.method === "POST" && !id) {
    if (!user) return json({ error: "Not authenticated" }, 401);

    const contentType = req.headers.get("content-type") || "";
    if (!ALLOWED_TYPES.has(contentType)) {
      return json({ error: "Unsupported image type" }, 415);
    }
    // v6.071 — at most 300 photos per hour for an account (a long offline backlog still fits), so one account cannot fill the database
    if (await isLimited("photo_upload", user.id, 300, 60)) return json({ error: "Too many photos" }, 429);
    const body = new Uint8Array(await req.arrayBuffer());
    if (body.byteLength === 0) return json({ error: "Empty file" }, 400);
    if (body.byteLength > MAX_BYTES) {
      return json({ error: "File too large (2MB max)" }, 413);
    }

    const rows = await sql<{ id: string }[]>`
      INSERT INTO catch_photos (data, mime_type, size_bytes, created_by_id)
      VALUES (${body}, ${contentType}, ${body.byteLength}, ${user.id})
      RETURNING id
    `;
    await recordEvent("photo_upload", user.id);
    const photoId = rows[0].id;
    const origin = env.PUBLIC_API_URL || absoluteUrl(req).origin;
    return json({ file_url: `${origin}/api/catch-photos/${photoId}` });
  }

  if (req.method === "GET" && id) {
    const rows = await sql<{ data: Uint8Array; mime_type: string }[]>`
      SELECT data, mime_type FROM catch_photos WHERE id = ${id}
    `;
    if (!rows.length) return new Response("Not found", { status: 404 });
    const row = rows[0];
    return new Response(row.data as unknown as ConstructorParameters<typeof Response>[0], {
      headers: {
        "content-type": row.mime_type,
        // Photo bytes never change once uploaded (catches are re-photographed
        // by uploading a new one, not by mutating this row), so cache hard.
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  }

  if (req.method === "DELETE" && id) {
    if (!user) return json({ error: "Not authenticated" }, 401);
    const deleted = await gcPhotoId(id);
    return json({ deleted });
  }

  return json({ error: "Not found" }, 404);
}
