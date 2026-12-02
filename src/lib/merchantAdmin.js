import { base44 } from "@/api/base44Client";
import { effectiveRoles, highestRole } from "@/lib/roles";

// v4.026 — admin helpers for merchants, moved here from AdminTraders.jsx when
// the "Търговци" menu was removed (approval now sits at the top of "Водоеми" /
// "Търговски обекти" under "Одобрени търговци").

// Same role-grant logic AdminTraders.jsx always had: fold the current role
// scalar in first (effectiveRoles) so an admin who is also the merchant being
// approved never loses the admin role.
export async function grantMerchantRole(userId) {
  if (!userId) return;
  try {
    const users = await base44.asServiceRole.entities.User.filter({ id: userId });
    const u = users && users[0];
    if (!u) return;
    const currentRoles = effectiveRoles(u);
    const newRoles = currentRoles.includes("water_owner") ? currentRoles : [...currentRoles, "water_owner"];
    const newRole = highestRole(newRoles);
    await base44.asServiceRole.entities.User.update(u.id, { roles: newRoles, role: newRole });
  } catch (e) {
    console.error("Failed to grant merchant role:", e);
  }
}

export async function setMerchantStatus(type, item, status) {
  if (type === "water_body") await base44.entities.WaterBody.update(item.id, { status });
  else await base44.entities.Venue.update(item.id, { status });
  if (status === "approved" && item.created_by_id) await grantMerchantRole(item.created_by_id);
}

// Returns false when no user has that e-mail.
export async function reassignMerchantOwner(type, id, email) {
  const users = await base44.entities.User.filter({ email: String(email || "").trim() });
  const target = users && users[0];
  if (!target) return false;
  await base44.admin.merchants.reassignOwner(type, id, target.id);
  await grantMerchantRole(target.id);
  return true;
}
