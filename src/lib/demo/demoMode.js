// v4.035 — demo mode switch (v4.038: the demo account is always a plain user). The flag lives in sessionStorage (this tab only):
// it is gone when the tab is closed and nothing about it is ever saved on the
// server. See demoBoot.js / demoServer.js / memoryIdb.js for what it changes.
const KEY = "catchcount_demo_mode";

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
  } catch {
    // ignore
  }
  window.location.href = to;
}
