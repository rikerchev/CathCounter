import { base44 } from "@/api/base44Client";
import { isDemoMode } from "@/lib/demo/demoMode";

// v6.012 — the device side of the push notifications (server/routes/push.ts, public/sw.js): the app subscribes the
// device, so that the organizer's "pause" reaches the phone also with a locked screen.
// status: "unsupported" | "denied" | "off" (can be turned on) | "on"

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    !isDemoMode()
  );
}

function keyToBytes(b64url) {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// the service worker is only there in the built app; do not wait for it for ever
function readyRegistration() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
  ]);
}

export async function pushStatus() {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  try {
    const reg = await readyRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    return sub ? "on" : "off";
  } catch {
    return "off";
  }
}

// Turns the notifications on (asks for the permission when `ask`, which needs a tap) and gives the subscription of
// the device to the server. Returns the new status.
export async function enablePush({ ask = false } = {}) {
  if (!pushSupported()) return "unsupported";
  let permission = Notification.permission;
  if (permission === "default" && ask) permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "off";
  const reg = await readyRegistration();
  if (!reg) throw new Error("no service worker");
  const { publicKey } = await base44.push.key();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) });
  }
  // the server knows the device again (also after another account used this phone)
  await base44.push.subscribe(sub.toJSON());
  return "on";
}

export async function disablePush() {
  try {
    const reg = await readyRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      await base44.push.unsubscribe(sub.endpoint).catch(() => {});
      await sub.unsubscribe();
    }
  } catch {
    // nothing to remove
  }
  return pushStatus();
}
