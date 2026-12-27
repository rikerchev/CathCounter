// The push tests use two fixed user ids; the push_subscriptions table has a foreign key to users, so the two users must exist.
import { sql } from "../server/db.js";
export async function seedPushUsers(): Promise<void> {
  await sql`INSERT INTO users (id, email, full_name, role, roles, email_verified) VALUES
    ('11111111-1111-1111-1111-111111111111', 'push-a@test.invalid', 'Push A', 'user', ${["user"]}, TRUE),
    ('22222222-2222-2222-2222-222222222222', 'push-b@test.invalid', 'Push B', 'user', ${["user"]}, TRUE)
    ON CONFLICT DO NOTHING`;
}
