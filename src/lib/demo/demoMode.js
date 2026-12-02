// v4.035 — demo mode switch. The flag lives in sessionStorage (this tab only):
// it is gone when the tab is closed and nothing about it is ever saved on the
// server. See demoBoot.js / demoServer.js / memoryIdb.js for what it changes.
const KEY = "catchcount_demo_mode";
const ROLE_KEY = "catchcount_demo_role";

export const DEMO_ROLES = ["user", "water_owner", "advertiser", "admin"];

export function isDemoMode() {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

// "demo" / "demo" typed into the normal login form.
export function isDemoLogin(email, password) {
  return String(email || "").trim().toLowerCase() === "demo" && String(password || "") === "demo";
}

export function getDemoRole() {
  try {
    const r = sessionStorage.getItem(ROLE_KEY);
    return DEMO_ROLES.includes(r) ? r : "user";
  } catch {
    return "user";
  }
}

export function setDemoRole(role) {
  try {
    sessionStorage.setItem(ROLE_KEY, DEMO_ROLES.includes(role) ? role : "user");
  } catch {
    // ignore
  }
}

export function startDemoMode(returnTo = "/") {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // ignore
  }
  window.location.href = returnTo;
}

export function exitDemoMode(to = "/login") {
  try {
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(ROLE_KEY);
  } catch {
    // ignore
  }
  window.location.href = to;
}
