// Train Bot coach dashboard: a static page that talks straight to Supabase. Row-level security
// in the database decides what a coach can see (supabase/migrations), so nothing here is trusted.
"use strict";

const cfg = window.TRAIN_BOT_CONFIG || {};
const app = document.getElementById("app");
const JOIN_LINK = "https://testflight.apple.com/join/bWRXu9Eg";
// A password-reset link lands here with "type=recovery" in the address. Note it before supabase-js reads
// and clears the address, so start-up shows "Set a new password" instead of signing straight in.
let recovering = /[#&?]type=recovery(&|$)/.test((location.hash || "") + "&" + (location.search || ""));
const db = cfg.url && cfg.key ? supabase.createClient(cfg.url, cfg.key) : null;

// ---- tiny DOM helper: every string goes in as text, never HTML ----
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const show = (...nodes) => app.replaceChildren(...nodes);

const kg = (n) => (n == null ? "–" : `${Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })} kg`);
const day = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
function ago(d) {
  if (!d) return "never";
  const days = Math.floor((Date.now() - new Date(d)) / 86400000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

let me = null; // { id, name }

const REFRESH_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';

function topBar() {
  const refresh = h("button", { class: "icon", "aria-label": "Refresh", onclick: () => route() });
  refresh.innerHTML = REFRESH_ICON; // fixed markup, no user data
  return h("header", { class: "top" },
    h("a", { href: "#", class: "brand" }, h("img", { src: "apple-touch-icon.png", alt: "" }), "Train Bot ", h("b", {}, "Coach")),
    me ? h("div", { class: "row", style: "gap:2px" }, refresh,
      h("a", { class: "btn link", href: "#account" }, "Account")) : null);
}

// On the home screen the page runs as its own app; in a browser it's a tab.
const standalone = window.navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function store(key, value) {
  try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { return null; }
}

function installTip() {
  if (standalone || !isIOS || store("tb.tipDismissed")) return null;
  const tip = h("div", { class: "tip" },
    h("img", { src: "apple-touch-icon.png", alt: "" }),
    h("div", {}, h("b", {}, "Keep it on your phone"), h("div", { class: "muted" }, "Tap Share, then Add to Home Screen. It opens like an app.")),
    h("button", { class: "link", onclick: () => { store("tb.tipDismissed", "1"); tip.remove(); } }, "Hide"));
  return tip;
}

// ---- sign in ----
// Coaches sign in with email and password. Email links open in Safari, which on iOS keeps a
// separate sign-in from the home-screen app, so links are only used to confirm an address or
// reset a password; the coach then signs in inside the app.
const HERE = () => location.origin + location.pathname;

function signInScreen(message, mode = "signin") {
  const creating = mode === "create";
  const email = h("input", { type: "email", autocomplete: "username", inputmode: "email", placeholder: "you@example.com", required: true,
    value: store("tb.email") || "" });
  const password = h("input", { type: "password", autocomplete: creating ? "new-password" : "current-password", minlength: 8, required: true,
    placeholder: creating ? "8+ characters, letters and numbers" : "" });
  const status = h("p", { class: "err" });
  const note = h("p", { class: "muted small", style: "margin:0" }, message || "");
  const go = h("button", { class: "primary wide-btn", type: "submit" }, creating ? "Create account" : "Sign in");
  const form = h("form", { class: "stack", style: "max-width:420px",
    onsubmit: async (e) => {
      e.preventDefault();
      const address = email.value.trim();
      go.disabled = true; status.textContent = "";
      store("tb.email", address);
      if (creating) {
        const { data, error } = await db.auth.signUp({ email: address, password: password.value, options: { emailRedirectTo: HERE() } });
        go.disabled = false;
        if (error) { status.textContent = error.message; return; }
        if (data.session) return start();
        return signInScreen(`We've emailed ${address}. Tap the link in that email to confirm it, then come back here and sign in.`);
      }
      const { error } = await db.auth.signInWithPassword({ email: address, password: password.value });
      go.disabled = false;
      if (error) {
        status.textContent = /confirm/i.test(error.message)
          ? "Confirm your email first: tap the link we sent you, then sign in here."
          : "That email and password don't match.";
        return;
      }
      start();
    } },
    note,
    h("label", {}, "Email", email),
    h("label", {}, creating ? "Choose a password" : "Password", password),
    creating ? h("p", { class: "muted small", style: "margin:0" }, "By creating an account you agree to the ",
      h("a", { href: "terms.html" }, "coach terms and privacy notice"), ".") : null,
    go, status,
    h("div", { class: "row" },
      h("button", { class: "link", type: "button", onclick: () => signInScreen("", creating ? "signin" : "create") },
        creating ? "I already have an account" : "New coach? Create an account"),
      creating ? null : h("button", { class: "link", type: "button", onclick: async () => {
        const address = email.value.trim();
        if (!address) { status.textContent = "Type your email first."; return; }
        store("tb.email", address);
        const { error } = await db.auth.resetPasswordForEmail(address, { redirectTo: HERE() });
        status.textContent = "";
        note.textContent = error ? `Couldn't send the email: ${error.message}`
          : `If ${address} has an account, we've emailed a link to set a new password.`;
      } }, "Forgot password?")));
  show(topBar(), h("section", { class: "stack" },
    h("h1", {}, creating ? "Create your coach account" : "See how your clients are training"),
    creating ? null : h("p", { class: "muted", style: "max-width:60ch;margin:0" },
      "Clients who connect share their lift weights, sessions and the reasons Train Bot changed each weight. You can suggest a new weight; they decide whether to accept."),
    form, installTip(),
    h("p", { class: "muted small" }, h("a", { href: "about.html" }, "What Train Bot Coach does"), " · ", h("a", { href: "terms.html" }, "Terms and privacy"))));
}

function newPasswordScreen() {
  const password = h("input", { type: "password", autocomplete: "new-password", minlength: 8, required: true, placeholder: "8+ characters, letters and numbers" });
  const err = h("p", { class: "err" });
  show(topBar(), h("form", { class: "stack", style: "max-width:420px",
    onsubmit: async (e) => {
      e.preventDefault();
      const { error } = await db.auth.updateUser({ password: password.value });
      if (error) { err.textContent = error.message; return; }
      recovering = false;
      start(standalone ? "" : "Password saved. If you use TB Coach from your home screen, sign in there with the new password.");
    } },
    h("h1", {}, "Set a new password"),
    h("label", {}, "New password", password),
    h("button", { class: "primary wide-btn", type: "submit" }, "Save password"), err));
}

function becomeCoachScreen() {
  const name = h("input", { autocomplete: "name", placeholder: "Sam Taylor", maxlength: 80, required: true });
  const err = h("p", { class: "err" });
  show(topBar(), h("form", { class: "stack", style: "max-width:420px",
    onsubmit: async (e) => {
      e.preventDefault();
      const { error } = await db.rpc("become_coach", { name: name.value });
      if (error) { err.textContent = error.message; return; }
      start();
    } },
    h("h1", {}, "Welcome"),
    h("p", { class: "muted" }, "Your clients see this name in Train Bot."),
    h("label", {}, "Your name", name),
    h("button", { class: "primary", type: "submit" }, "Continue"), err));
}

// ---- clients ----
async function loadClients() {
  const { data: conns, error } = await db.from("connections")
    .select("id, client_id, share_progress, share_sessions, created_at, client:profiles!connections_client_id_fkey(display_name)")
    .eq("coach_id", me.id).eq("status", "active").order("created_at");
  if (error) throw error;
  const ids = conns.map((c) => c.client_id);
  if (!ids.length) return [];
  const [states, sessions, open] = await Promise.all([
    db.from("shared_lift_states").select("client_id, programme, updated_at").in("client_id", ids),
    db.from("shared_sessions").select("client_id, date, payload").in("client_id", ids).order("date", { ascending: false }).limit(200),
    db.from("suggestions").select("client_id, status, responded_at").eq("coach_id", me.id)
      .or(`status.eq.proposed,responded_at.gte."${new Date(Date.now() - 30 * 86400000).toISOString()}"`),
  ]);
  return conns.map((c) => {
    const st = (states.data || []).find((s) => s.client_id === c.client_id);
    const last = (sessions.data || []).find((s) => s.client_id === c.client_id);
    const mine = (open.data || []).filter((s) => s.client_id === c.client_id);
    const seen = Number(store(`tb.seen.${c.client_id}`) || 0);
    return { ...c, name: c.client?.display_name || "Client", programme: st?.programme, lastSession: last,
             openSuggestions: mine.filter((s) => s.status === "proposed").length,
             answered: mine.filter((s) => (s.status === "accepted" || s.status === "declined") && new Date(s.responded_at) > seen).length };
  });
}

/// "Needs attention" follows what Train Bot itself flags: a deload, a paused lift, or a week off.
function attention(c) {
  const last = c.lastSession;
  if (!last) return c.share_sessions ? { text: "No sessions yet", cls: "info" } : null;
  const days = (Date.now() - new Date(last.date)) / 86400000;
  if (days > 7) return { text: `No session for ${Math.floor(days)} days`, cls: "warn" };
  const exs = last.payload?.exercises || [];
  if (exs.some((e) => e.changeKind === "paused")) return { text: "Lift paused", cls: "warn" };
  if (exs.some((e) => e.changeKind === "decrease")) return { text: "Weight lowered", cls: "warn" };
  return { text: "On track", cls: "ok" };
}

async function clientsScreen() {
  show(topBar(), h("p", { class: "muted" }, "Loading clients…"));
  let clients, inbox;
  try { [clients, inbox] = await Promise.all([loadClients(), loadInbox().catch(() => [])]); } catch (e) { return show(topBar(), h("p", { class: "err" }, e.message)); }
  const waiting = openCount(inbox);
  if (navigator.setAppBadge) (waiting ? navigator.setAppBadge(waiting) : navigator.clearAppBadge()).catch(() => {});
  const inviteBox = h("div", { class: "stack" });
  const inviteBtn = h("button", { class: "primary", onclick: async () => {
    inviteBtn.disabled = true;
    const { data: code, error } = await db.rpc("create_invite");
    inviteBtn.disabled = false;
    if (error) { inviteBox.replaceChildren(h("p", { class: "err" }, error.message)); return; }
    const text = `I'd like to coach you in Train Bot. Install it from ${JOIN_LINK}, then go to Profile → Coach → Connect and enter ${code.slice(0, 4)} ${code.slice(4)}. The code works once, for 14 days.`;
    inviteBox.replaceChildren(h("div", { class: "notice stack" },
      h("div", { class: "eyebrow" }, "Invite code"),
      h("div", { class: "code" }, `${code.slice(0, 4)} ${code.slice(4)}`),
      h("p", { class: "small muted" }, text),
      h("div", { class: "row" },
        navigator.share ? h("button", { class: "primary", onclick: () => navigator.share({ text }).catch(() => {}) }, "Send to client") : null,
        h("button", { onclick: (e) => copy(text, e.target) }, "Copy message"))));
  } }, "Invite a client");

  const list = clients.length ? h("div", { class: "clients" }, clients.map((c) => {
    const a = attention(c);
    return h("a", { class: "client", href: `#client/${c.client_id}` },
      h("div", {}, h("h3", {}, c.name), h("div", { class: "muted small" },
        [c.programme, c.lastSession ? `Last session ${ago(c.lastSession.date)}` : null].filter(Boolean).join(" · ") || "Nothing shared yet")),
      h("div", { class: "row" },
        c.answered ? h("span", { class: "badge ok" }, `Answered your suggestion${c.answered > 1 ? "s" : ""}`) : null,
        c.openSuggestions ? h("span", { class: "badge info" }, `${c.openSuggestions} suggestion${c.openSuggestions > 1 ? "s" : ""} waiting`) : null,
        a ? h("span", { class: `badge ${a.cls}` }, a.text) : null));
  })) : h("div", { class: "stack" },
    h("div", { class: "card" }, h("p", { class: "muted", style: "margin:0" }, "No clients yet. Create an invite code and send it to someone you coach. Until then, look around with a sample client.")),
    h("div", { class: "clients" }, demoRow()));

  show(topBar(), h("section", { class: "stack" },
    h("div", { class: "row spread" }, h("h1", {}, "Clients"), inviteBtn),
    seg([["clients", "Clients"], ["inbox", `Inbox${waiting ? ` (${waiting})` : ""}`], ["roster", "Roster"]], "clients", (v) => { if (v !== "clients") location.hash = `#${v}`; }),
    inviteBox, clients.length ? await pushTip() : null, list, await openInvites(), installTip()));
}

/// Codes not used yet, with the option to cancel one (say, sent to the wrong person).
async function openInvites() {
  const { data } = await db.from("invites").select("code, expires_at").eq("coach_id", me.id).is("used_at", null)
    .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false });
  if (!data?.length) return null;
  return h("div", { class: "card" }, h("h2", {}, "Codes not used yet"),
    data.map((i) => {
      const row = h("div", { class: "row spread session" },
        h("div", {}, h("b", { class: "sets" }, `${i.code.slice(0, 4)} ${i.code.slice(4)}`), " ",
          h("span", { class: "muted small" }, `works until ${day(i.expires_at)}`)),
        h("button", { class: "link", onclick: async () => {
          const { error } = await db.rpc("cancel_invite", { invite_code: i.code });
          if (error) row.append(h("p", { class: "err" }, error.message)); else row.remove();
        } }, "Cancel"));
      return row;
    }));
}

async function copy(text, button) {
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; }
  catch { button.textContent = "Select and copy the text above"; }
}

// ---- one client ----
function setsLine(sets) {
  const work = sets.filter((s) => !s.warmup);
  if (!work.length) return "";
  const groups = [];
  for (const s of work) {
    const g = groups[groups.length - 1];
    const label = `${s.reps}${s.amrap ? "+" : ""}`;
    if (g && g.w === s.weightKg && g.label === label) g.n++; else groups.push({ w: s.weightKg, label, n: 1 });
  }
  const rpes = work.map((s) => s.rpe).filter((r) => r != null);
  return groups.map((g) => `${g.n}×${g.label} @ ${kg(g.w)}`).join(", ") + (rpes.length ? ` · RPE ${rpes.join(", ")}` : "");
}

async function clientScreen(clientId, tab = "overview", lift) {
  show(topBar(), h("p", { class: "muted" }, "Loading…"));
  const since = new Date(Date.now() - 27 * 7 * 86400000).toISOString(); // six months of trends, plus the week in progress
  const demo = isDemo(clientId);
  const [conn, states, sessions, suggestions] = demo ? (() => { const d = demoData(); return [d.conn, d.states, d.sessions, d.suggestions]; })() : await Promise.all([
    db.from("connections").select("id, share_progress, share_sessions, created_at, client:profiles!connections_client_id_fkey(display_name)")
      .eq("coach_id", me.id).eq("client_id", clientId).eq("status", "active").maybeSingle(),
    db.from("shared_lift_states").select("programme, payload, plan, updated_at").eq("client_id", clientId).maybeSingle(),
    db.from("shared_sessions").select("id, date, payload").eq("client_id", clientId).gte("date", since).order("date", { ascending: false }).limit(500),
    db.from("suggestions").select("*").eq("client_id", clientId).eq("coach_id", me.id).order("created_at", { ascending: false }).limit(100),
  ]);
  if (!conn.data) return show(topBar(), h("p", {}, "This client isn't connected to you any more. ", h("a", { href: "#" }, "Back to clients")));
  const c = conn.data;
  const lifts = states.data?.payload || [];
  const name = c.client?.display_name || "Client";
  const comments = demo ? demoData().comments.data.map((x) => ({ ...x, author_id: x.author_id === "coach" ? me.id : x.author_id }))
    : ((await db.from("comments").select("*").eq("connection_id", c.id).order("created_at")).data || []);
  if (!demo && comments.some((x) => x.author_id !== me.id && !x.read_at)) db.rpc("read_comments", { connection: c.id }).then(() => {}, () => {});
  const thread = (kind, target) => commentThread({ comments, kind, target, connection: c.id, name, demo, onSent: () => clientScreen(clientId, tab, lift) });

  const liftCards = c.share_progress ? (lifts.length ? h("div", { class: "grid" }, lifts.map((l) =>
    h("div", { class: "card" },
      h("div", { class: "row spread" }, h("h3", {}, l.name + (l.tier > 1 ? ` · T${l.tier}` : "")), l.paused ? h("span", { class: "badge warn" }, "Paused") : null),
      h("div", { class: "big" }, kg(l.weightKg)),
      h("div", { class: "muted small" }, [l.isTrainingMax ? "Training max" : "Working weight",
        l.bestEstimatedMaxKg ? `best estimated max ${kg(l.bestEstimatedMaxKg)}` : null,
        l.lastTrained ? `trained ${ago(l.lastTrained)}` : null].filter(Boolean).join(" · ")))))
    : h("p", { class: "muted" }, "No lift weights yet. They arrive after the client's next workout."))
    : h("p", { class: "muted" }, "This client isn't sharing progress.");

  const sessionList = c.share_sessions ? ((sessions.data || []).length ? h("div", { class: "card" }, sessions.data.slice(0, 30).map((s) => {
    const p = s.payload;
    return h("div", { class: "session" },
      h("div", { class: "row spread" }, h("h3", {}, `${p.name}${p.isTest ? " (tests)" : ""}`), h("span", { class: "muted small" }, day(s.date))),
      (p.exercises || []).map((e) => h("div", { class: "ex" },
        h("div", {}, h("b", {}, e.name), " ", h("span", { class: "sets" }, setsLine(e.sets))),
        e.changeText || e.reason ? h("div", { class: "reason" }, [e.changeText, e.reason].filter(Boolean).join(". ")) : null)),
      thread("session", s.id));
  })) : h("p", { class: "muted" }, "No sessions shared yet."))
    : h("p", { class: "muted" }, "This client isn't sharing sessions.");

  // Suggest a weight
  const liftSel = h("select", {}, lifts.map((l) => h("option", { value: `${l.lift}|${l.tier}` }, `${l.name}${l.tier > 1 ? ` (T${l.tier})` : ""} · now ${kg(l.weightKg)}`)));
  const weight = h("input", { type: "number", min: "1", max: "499", step: "0.5", inputmode: "decimal", placeholder: "e.g. 92.5", required: true });
  const note = h("textarea", { rows: 2, maxlength: 500, placeholder: "Why (your client sees this)" });
  const err = h("p", { class: "err" });
  const form = lifts.length ? h("form", { class: "card",
    onsubmit: async (e) => {
      e.preventDefault();
      if (demo) { err.textContent = DEMO_NOTE; return; }
      const [lift, tier] = liftSel.value.split("|");
      const { error } = await db.from("suggestions").insert({ connection_id: c.id, coach_id: me.id, client_id: clientId,
        kind: "setWeight", lift, tier: Number(tier), weight_kg: Number(weight.value), note: note.value.trim() || null });
      if (error) { err.textContent = error.message; return; }
      clientScreen(clientId, tab);
    } },
    h("h2", {}, "Suggest a weight"),
    h("p", { class: "muted small", style: "margin:0" }, "Your client sees it on their Today screen and decides. Train Bot rounds it to plates they can load and warns them about jumps over 10%."),
    h("label", {}, "Lift", liftSel), h("label", {}, "New weight (kg)", weight), h("label", {}, "Note", note),
    h("div", {}, h("button", { class: "primary", type: "submit" }, "Send suggestion")), err) : null;

  const statusBadge = { proposed: ["Waiting", "info"], accepted: ["Accepted", "ok"], declined: ["Declined", "warn"], expired: ["Expired", "warn"], withdrawn: ["Withdrawn", "warn"] };
  const sugList = (suggestions.data || []).length ? h("div", { class: "card" }, suggestions.data.slice(0, 30).map((s) =>
    h("div", { class: "session" },
      h("div", { class: "row spread" },
        h("div", {}, h("b", {}, `${(lifts.find((l) => l.lift === s.lift)?.name) || s.lift}: ${kg(s.weight_kg)}`), " ", h("span", { class: "muted small" }, day(s.created_at))),
        h("div", { class: "row" },
          h("span", { class: `badge ${statusBadge[s.status][1]}` }, statusBadge[s.status][0]),
          s.status === "proposed" ? h("button", { class: "link", onclick: async () => { await db.rpc("withdraw_suggestion", { suggestion_id: s.id }); clientScreen(clientId, tab); } }, "Withdraw") : null)),
      s.note ? h("div", { class: "reason" }, `“${s.note}”`) : null,
      s.result ? h("div", { class: "reason" }, s.result) : null,
      thread("suggestion", s.id)))) : null;

  const plan = states.data?.plan || null;
  const trendData = { clientId, c, lifts, plan, sessions: prepare(sessions.data), suggestions: suggestions.data || [] };
  store(`tb.seen.${clientId}`, String(Date.now()));
  const render = () => {
    if (tab === "lift") return show(topBar(), h("section", { class: "stack" }, liftView(trendData, lift, render)));
    const body = tab === "trends" ? trendsView(trendData, render)
      : tab === "sessions" ? [sessionList]
      : [headsUpCard(c.share_sessions ? trendData.sessions : [], c.share_progress ? plan : null, clientId),
         c.share_sessions ? weekFacts(trendData.sessions, name, plan) : null, plan ? nextWorkoutCard(plan) : null,
         messagesCard(thread, name),
         h("h2", {}, "Lifts"), liftCards, form, sugList ? h("h2", {}, "Suggestions") : null, sugList, demo ? null : endCoaching(c, name)];
    show(topBar(), h("section", { class: "stack" },
      h("a", { href: "#", class: "back" }, "‹ Clients"),
      demo ? h("div", { class: "notice small" }, "A sample client with made-up training, so you can see how everything works. It disappears once you have a real client.") : null,
      h("div", {}, h("h1", {}, name),
        h("p", { class: "muted", style: "margin:4px 0 0" }, [states.data?.programme,
          plan ? `${plan.programmeDaysPerWeek} days a week` : null, `connected ${ago(c.created_at)}`,
          states.data?.updated_at ? `last update ${ago(states.data.updated_at)}` : null].filter(Boolean).join(" · "))),
      seg([["overview", "Overview"], ["trends", "Trends"], ["sessions", "Sessions"]], tab,
        (v) => { location.hash = `#client/${clientId}${v === "overview" ? "" : "/" + v}`; }),
      body,
      h("p", { class: "muted small" }, "Pain reports and injuries are never shared. Where the client reported pain, you see the weights without the reason.")));
  };
  render();
}

// ---- comments ----
/// Comments on one thing (a session, a suggestion, or general), with a box to add one.
function commentThread({ comments, kind, target, connection, name, demo, onSent }) {
  const mine = comments.filter((x) => x.target_kind === kind && (kind === "general" || x.target_id === String(target)));
  const box = h("div", { class: "thread" });
  const list = mine.map((x) => h("div", { class: `cmt${x.author_id === me.id ? " me" : ""}` },
    h("div", { class: "who small" }, h("b", {}, x.author_id === me.id ? "You" : name), " · ", ago(x.created_at),
      x.author_id !== me.id && !x.read_at ? h("span", { class: "badge info", style: "margin-left:6px" }, "New") : null),
    h("div", {}, x.body)));
  const open = () => {
    const text = h("textarea", { rows: 2, maxlength: 1000, placeholder: `Write to ${name}` });
    const err = h("p", { class: "err" });
    const send = h("button", { class: "primary", type: "submit" }, "Send");
    box.replaceChildren(...list, h("form", { class: "stack", style: "gap:6px", onsubmit: async (e) => {
      e.preventDefault();
      if (demo) { err.textContent = DEMO_NOTE; return; }
      if (!text.value.trim()) return;
      send.disabled = true;
      const { error } = await db.rpc("add_comment", { connection, kind, target: kind === "general" ? null : String(target), body: text.value });
      if (error) { err.textContent = error.message; send.disabled = false; return; }
      onSent();
    } }, text, h("div", { class: "row" }, send, h("button", { type: "button", class: "link", onclick: closed }, "Cancel")), err));
    text.focus();
  };
  const closed = () => box.replaceChildren(...list,
    h("button", { class: "link small", style: "padding:0;align-self:flex-start", onclick: open }, mine.length ? "Reply" : kind === "general" ? "Write a message" : "Comment"));
  closed();
  return box;
}

function messagesCard(thread, name) {
  return h("div", { class: "card" }, h("h2", {}, "Messages"),
    h("p", { class: "muted small", style: "margin:0" }, `Notes between you and ${name}. Comments on a session or a suggestion sit with it. ${name} sees them on their Today screen and can reply.`),
    thread("general", null));
}

/// The coach stops coaching this client, after a confirmation on the page.
function endCoaching(c, name) {
  const box = h("div", { class: "stack" });
  const ask = () => box.replaceChildren(h("div", { class: "notice stack" },
    h("b", {}, `Stop coaching ${name}?`),
    h("p", { class: "small", style: "margin:0" }, `You lose access to ${name}'s training straight away and any waiting suggestions are withdrawn. ${name}'s training in Train Bot carries on as before. To coach them again, send a new invite.`),
    h("div", { class: "row" },
      h("button", { class: "primary", onclick: async (e) => {
        e.target.disabled = true;
        const { error } = await db.rpc("end_coaching", { connection: c.id });
        if (error) { box.append(h("p", { class: "err" }, error.message)); e.target.disabled = false; return; }
        location.hash = "";
      } }, "Stop coaching"),
      h("button", { onclick: reset }, "Keep coaching"))));
  const reset = () => box.replaceChildren(h("div", {}, h("button", { class: "link", style: "padding:0", onclick: ask }, `Stop coaching ${name}`)));
  reset();
  return box;
}

// ---- account ----
async function accountScreen() {
  const { data: { user } } = await db.auth.getUser();
  const status = (el) => h("p", { class: "small muted", style: "margin:0" }, el);
  const name = h("input", { value: me.name || "", maxlength: 80, required: true, autocomplete: "name" });
  const nameNote = status("");
  const password = h("input", { type: "password", minlength: 8, required: true, autocomplete: "new-password", placeholder: "8+ characters, letters and numbers" });
  const passNote = status("");
  const confirmText = h("input", { autocomplete: "off", autocapitalize: "characters", placeholder: "DELETE" });
  const delNote = h("p", { class: "err" });
  show(topBar(), h("section", { class: "stack", style: "max-width:520px" },
    h("a", { href: "#", class: "back" }, "‹ Clients"),
    h("h1", {}, "Account"),
    h("p", { class: "muted", style: "margin:0" }, `Signed in as ${user?.email || "—"}`),
    h("form", { class: "card", onsubmit: async (e) => {
      e.preventDefault();
      const { error } = await db.rpc("become_coach", { name: name.value });
      if (error) { nameNote.textContent = error.message; return; }
      me.name = name.value.trim(); nameNote.textContent = "Saved. Clients see the new name next time they open Train Bot.";
    } }, h("h2", {}, "Your name"), h("label", {}, "Clients see this in Train Bot", name),
      h("div", {}, h("button", { class: "primary", type: "submit" }, "Save name")), nameNote),
    h("form", { class: "card", onsubmit: async (e) => {
      e.preventDefault();
      const { error } = await db.auth.updateUser({ password: password.value });
      passNote.textContent = error ? error.message : "Password changed.";
      if (!error) password.value = "";
    } }, h("h2", {}, "Change password"), h("label", {}, "New password", password),
      h("div", {}, h("button", { type: "submit" }, "Change password")), passNote),
    await pushCard(),
    h("div", { class: "card" }, h("h2", {}, "Sign out"),
      h("p", { class: "muted small", style: "margin:0" }, "Your clients stay connected. Sign in again with your email and password."),
      h("div", {}, h("button", { onclick: async () => { await turnOffPush().catch(() => {}); await db.auth.signOut(); me = null; location.hash = ""; start(); } }, "Sign out"))),
    h("form", { class: "card", onsubmit: async (e) => {
      e.preventDefault();
      if (confirmText.value.trim().toUpperCase() !== "DELETE") { delNote.textContent = "Type DELETE to confirm."; return; }
      await turnOffPush().catch(() => {});
      const { error } = await db.rpc("delete_my_account");
      if (error) { delNote.textContent = error.message; return; }
      await db.auth.signOut().catch(() => {});
      me = null; location.hash = "";
      start("Your account and everything in it has been deleted.");
    } }, h("h2", {}, "Delete account"),
      h("p", { class: "small", style: "margin:0" }, "This deletes your coach account, your invite codes and your suggestions, and disconnects every client. Their training in Train Bot carries on; they see that coaching ended. It can't be undone."),
      h("label", {}, "Type DELETE to confirm", confirmText),
      h("div", {}, h("button", { class: "danger", type: "submit" }, "Delete my account")), delNote)));
}

// ---- routing ----
async function route() {
  const m = location.hash.match(/^#client\/([0-9a-f-]{36})(?:\/(trends|sessions|lift)(?:\/([A-Za-z]{1,40}))?)?$/i);
  if (m) await clientScreen(m[1], m[2] === "lift" && !m[3] ? "trends" : m[2] || "overview", m[3]);
  else if (location.hash === "#roster") await rosterScreen();
  else if (location.hash === "#inbox") await inboxScreen();
  else if (location.hash === "#account") await accountScreen();
  else await clientsScreen();
}

async function start(message) {
  if (!db) return show(h("p", { class: "err" }, "This dashboard isn't configured yet."));
  if (recovering) return newPasswordScreen();
  const { data: { session } } = await db.auth.getSession();
  // The reset link may finish signing in while this was waiting: keep the new-password screen up.
  if (recovering) return newPasswordScreen();
  if (!session) return signInScreen(message);
  const { data: prof } = await db.from("profiles").select("display_name, is_coach").eq("id", session.user.id).maybeSingle();
  if (!prof?.is_coach) { me = null; return becomeCoachScreen(); }
  me = { id: session.user.id, name: prof.display_name };
  await db.rpc("expire_old_suggestions");
  route();
}

window.addEventListener("hashchange", () => me && route());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && me) route(); });
if (db) db.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") { recovering = true; newPasswordScreen(); }
  else if (event === "SIGNED_IN" && !me && !recovering) start();
});
start();
