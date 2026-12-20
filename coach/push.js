// Train Bot coach dashboard: push notifications on this device (supabase/functions/push).
// On iPhone they work once the dashboard is on the home screen (iOS 16.4 or later).
"use strict";

const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function pushState() {
  if (!pushSupported()) return isIOS && !standalone ? "install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  return sub ? "on" : "off";
}

function keyBytes(b64) {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (ch) => ch.charCodeAt(0));
}

async function turnOnPush() {
  // Ask first, inside the tap: Safari only shows the prompt straight after a user action.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked. Allow them in Settings → Notifications → TB Coach.");
  const { data: key } = await db.rpc("push_public_key");
  if (!key) throw new Error("Notifications aren't set up on the server yet. Try again later.");
  const reg = await navigator.serviceWorker.register("sw.js");
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  const j = sub.toJSON();
  const { error } = await db.from("push_subscriptions").upsert({ endpoint: j.endpoint, user_id: me.id, p256dh: j.keys.p256dh, auth: j.keys.auth });
  if (error) throw error;
}

async function turnOffPush() {
  const reg = pushSupported() && (await navigator.serviceWorker.getRegistration());
  const sub = reg && (await reg.pushManager.getSubscription());
  if (!sub) return;
  await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe().catch(() => {});
}

const PUSH_WHAT = "You get one when a client connects, answers a suggestion, comments, has a lift lowered or paused, or is one miss from a lower weight.";

/// The Account card: state and one button.
async function pushCard() {
  const state = await pushState();
  const note = h("p", { class: "small muted", style: "margin:0" });
  const body = {
    on: ["Notifications are on for this device.", "Turn off"],
    off: ["Get a notification on this device when a client needs you.", "Turn on"],
    denied: ["Notifications are blocked for TB Coach. Allow them in Settings → Notifications → TB Coach, then come back.", null],
    install: ["On iPhone, add TB Coach to your home screen first (Share → Add to Home Screen), then open it from there and turn notifications on.", null],
    unsupported: ["This browser can't show notifications from TB Coach.", null],
  }[state];
  const btn = body[1] ? h("button", { class: state === "off" ? "primary" : null, onclick: async () => {
    btn.disabled = true; note.textContent = "";
    try { state === "on" ? await turnOffPush() : await turnOnPush(); accountScreen(); }
    catch (e) { note.textContent = e.message; btn.disabled = false; }
  } }, body[1]) : null;
  return h("div", { class: "card" }, h("h2", {}, "Notifications"),
    h("p", { class: "small", style: "margin:0" }, body[0]),
    h("p", { class: "small muted", style: "margin:0" }, PUSH_WHAT),
    btn ? h("div", {}, btn) : null, note);
}

/// A one-line offer on the clients screen, until it's on or dismissed.
async function pushTip() {
  if (store("tb.pushTipDismissed") || (await pushState()) !== "off") return null;
  const note = h("p", { class: "small err", style: "margin:0" });
  const tip = h("div", { class: "tip" },
    h("img", { src: "apple-touch-icon.png", alt: "" }),
    h("div", { class: "stack", style: "gap:6px" }, h("b", {}, "Know when a client needs you"),
      h("div", { class: "muted small" }, PUSH_WHAT),
      h("div", { class: "row" },
        h("button", { class: "primary", onclick: async (e) => {
          e.target.disabled = true;
          try { await turnOnPush(); tip.replaceChildren(h("div", { class: "small" }, "Notifications are on for this device.")); }
          catch (err) { note.textContent = err.message; e.target.disabled = false; }
        } }, "Turn on"),
        h("button", { class: "link", onclick: () => { store("tb.pushTipDismissed", "1"); tip.remove(); } }, "Not now")),
      note));
  return tip;
}

/// Tapping a notification while the app is open goes to its screen.
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (e) => {
  if (e.data && e.data.open) { try { location.hash = new URL(e.data.open).hash; } catch {} }
});
