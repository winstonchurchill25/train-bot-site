// Train Bot coach dashboard: what's coming, not only what happened. Two sources:
// - the plan's "ahead": the client's phone runs Train Bot's own rules on a copy of their training,
//   once with the next workout done and once missed (TrainBotEngine Coach.swift, SharedPlan.Ahead);
// - patterns in shared sessions that come before a miss: effort rising, AMRAP margins closing,
//   training less often.
// Loaded after trends.js and before app.js, whose helpers it uses at call time.
"use strict";

const LOWERS = ["decrease", "newScheme"];

/// "+2.5 kg → 102.5 kg" or "Same weight (100 kg)".
function aheadText(r) {
  if (!r) return "–";
  if (r.changeKind === "hold") return `same weight (${kg(r.weightAfterKg)})`;
  if (r.changeKind === "newScheme") return `${r.changeText} at ${kg(r.weightAfterKg)}`;
  return `${r.changeText} → ${kg(r.weightAfterKg)}`;
}
function aheadLine(ex) {
  const a = ex.ahead;
  if (!a || (!a.ifDone && !a.ifMissed)) return null;
  return h("div", { class: "ahead small" },
    h("span", {}, h("b", {}, "Done: "), aheadText(a.ifDone)),
    h("span", { class: a.ifMissed && a.ifMissed.changeKind === "decrease" ? "low" : null }, h("b", {}, "Missed: "), aheadText(a.ifMissed),
      a.missesInRow ? ` (${a.missesInRow} miss${a.missesInRow > 1 ? "es" : ""} in a row so far)` : ""));
}

/// Signals worth a look before Train Bot reacts, newest data only. Each has a key so a coach can
/// mark it done; it comes back if the numbers behind it change.
function headsUp(sessions, plan, now = Date.now()) {
  const items = [];
  // 1. The next miss would lower the weight or change the scheme.
  for (const ex of plan?.next?.exercises || []) {
    const a = ex.ahead, m = a?.ifMissed;
    if (!m || !LOWERS.includes(m.changeKind) || (m.changeKind === "newScheme" && !a.missesInRow)) continue;
    const what = m.changeKind === "decrease" ? `lowers ${ex.name.toLowerCase()} to ${kg(m.weightAfterKg)}` : `moves ${ex.name.toLowerCase()} to ${m.changeText} at ${kg(m.weightAfterKg)}`;
    items.push({ cls: a.missesInRow ? "warn" : "info", kind: "Next miss", lift: ex.lift, key: `ahead|${ex.lift}|${m.changeKind}|${m.weightAfterKg}|${a.missesInRow}`,
      bold: `A miss next workout ${what}.`,
      rest: a.missesInRow ? ` Missed reps ${a.missesInRow} session${a.missesInRow > 1 ? "s" : ""} in a row so far.` : "" });
  }
  const recent = sessions.filter((s) => now - s.date < 42 * DAY_MS);
  for (const { lift, name } of liftsByUse(recent)) {
    const rows = exercisesOf(recent, lift);
    // 2. Top-set RPE up by 2 or more over the last three sessions, ending at 9 or 10, weight not lowered.
    const rpe = rows.map((r) => ({ r, t: topSet(r.ex) })).filter((x) => x.t?.rpe != null).slice(-3);
    if (rpe.length === 3 && rpe.every((x, i) => !i || (x.t.rpe >= rpe[i - 1].t.rpe && x.t.weightKg >= rpe[i - 1].t.weightKg))
        && rpe[2].t.rpe - rpe[0].t.rpe >= 2 && rpe[2].t.rpe >= 9 && !missed(rpe[2].r.ex)) {
      const w = [...new Set(rpe.map((x) => num(x.t.weightKg, 2)))];
      items.push({ cls: "warn", kind: "Effort rising", lift, key: `rpe|${lift}|${rpe[2].r.session.date.getTime()}`,
        bold: `${name} is getting harder.`,
        rest: ` Top-set RPE ${rpe.map((x) => x.t.rpe).join(", ")} over the last three sessions, at ${w.join(" then ")} kg.` });
    }
    // 3. Reps beyond the minimum on the + set falling three times running, now 0 or 1.
    const amrap = rows.map((r) => ({ r, s: workSets(r.ex).filter((x) => x.amrap).pop() })).filter((x) => x.s).slice(-3);
    const over = amrap.map((x) => x.s.reps - x.s.targetReps);
    if (amrap.length === 3 && over[0] > over[1] && over[1] > over[2] && over[2] >= 0 && over[2] <= 1) {
      items.push({ cls: "warn", kind: "+ sets closing in", lift, key: `amrap|${lift}|${amrap[2].r.session.date.getTime()}`,
        bold: `${name} + sets are closing in on the minimum.`,
        rest: ` Reps beyond the minimum over the last three: ${over.join(", ")}.` });
    }
  }
  // 4. Training less often: the last two weeks against the two before.
  const a = sessions.filter((s) => now - s.date < 14 * DAY_MS).length;
  const b = sessions.filter((s) => now - s.date >= 14 * DAY_MS && now - s.date < 28 * DAY_MS).length;
  const days = planDays(plan);
  if (b >= 3 && b - a >= 2 && (!days || a < days * 2)) {
    items.push({ cls: "warn", kind: "Training less", key: `freq|${a}|${b}|${sessions.length ? sessions[sessions.length - 1].date.getTime() : 0}`,
      bold: "Training less often.", rest: ` ${a} session${a === 1 ? "" : "s"} in the last two weeks, ${b} in the two before${days ? `; the programme plans ${days} a week` : ""}.` });
  }
  return items;
}

const HEADS_UP_SOURCE = "Next miss: Train Bot's own rules, run ahead on the client's phone at their last sync. The rest: patterns in shared sessions. No advice added.";

function headsUpCard(sessions, plan, clientId) {
  const items = headsUp(sessions, plan);
  if (!items.length) return null;
  return h("div", { class: "card" }, h("h2", {}, "Heads-up"),
    h("div", {}, items.map((f) => h("div", { class: "fact" }, h("span", { class: `ic badge ${f.cls}` }, "!"),
      h("span", {}, h("b", {}, f.bold), f.rest, f.lift ? [" ", h("a", { href: `#client/${clientId}/lift/${f.lift}` }, "See lift")] : null)))),
    h("span", { class: "src" }, HEADS_UP_SOURCE));
}

/// One lift's next move, for the lift page.
function nextTimeCard(plan, lift) {
  const ex = (plan?.next?.exercises || []).find((e) => e.lift === lift && e.ahead);
  if (!ex) return null;
  const row = (label, r) => r ? h("div", { class: "fact" }, h("span", { class: `ic badge ${r.changeKind === "increase" ? "ok" : r.changeKind === "hold" ? "plain" : "warn"}` }, label === "Done" ? "✓" : "–"),
    h("span", {}, h("b", {}, `${label}: ${aheadText(r)}.`), r.reason ? ` “${stop(r.reason)}.”` : "")) : null;
  return h("div", { class: "card" },
    h("div", { class: "row spread" }, h("h2", {}, "Next time"), h("span", { class: "muted small" }, `${plan.next.name}${ex.label ? ` · ${ex.label}` : ""}`)),
    row("Done", ex.ahead.ifDone), row("Missed", ex.ahead.ifMissed),
    ex.ahead.missesInRow ? h("p", { class: "small", style: "margin:0" }, `Missed reps ${ex.ahead.missesInRow} session${ex.ahead.missesInRow > 1 ? "s" : ""} in a row so far.`) : null,
    h("span", { class: "src" }, "What Train Bot will tell the client, worked out on their phone at their last sync. “Missed” means each set two reps short."));
}

// ---- inbox: every client's heads-ups in one list ----
function doneMarks() {
  try { return JSON.parse(store("tb.done") || "{}") || {}; } catch { return {}; }
}
function markDone(key, on) {
  const marks = doneMarks(), cutoff = Date.now() - 90 * DAY_MS;
  for (const k in marks) if (marks[k] < cutoff) delete marks[k];
  if (on) marks[key] = Date.now(); else delete marks[key];
  store("tb.done", JSON.stringify(marks));
}

async function loadInbox() {
  const { data: conns, error } = await db.from("connections")
    .select("id, client_id, share_progress, share_sessions, created_at, client:profiles!connections_client_id_fkey(display_name)")
    .eq("coach_id", me.id).eq("status", "active").order("created_at");
  if (error) throw error;
  const ids = conns.map((c) => c.client_id);
  if (!ids.length) {
    // No clients yet: show what the inbox does with the sample client.
    const d = demoData();
    return headsUp(prepare(d.sessions.data), d.states.data.plan).map((it) => ({ ...it, clientId: DEMO_ID, name: DEMO_NAME, key: `${DEMO_ID}|${it.key}` }));
  }
  const since = new Date(Date.now() - 42 * DAY_MS).toISOString();
  const [sessions, states, sugs, unread] = await Promise.all([
    db.from("shared_sessions").select("client_id, date, payload").in("client_id", ids).gte("date", since).order("date").limit(2000),
    db.from("shared_lift_states").select("client_id, plan").in("client_id", ids),
    db.from("suggestions").select("id, client_id, lift, weight_kg, status, responded_at, result").eq("coach_id", me.id)
      .in("status", ["accepted", "declined"]).gte("responded_at", new Date(Date.now() - 30 * DAY_MS).toISOString()),
    db.from("comments").select("id, connection_id, author_id, target_kind, body, created_at").in("connection_id", conns.map((c) => c.id))
      .is("read_at", null).neq("author_id", me.id).order("created_at"),
  ]);
  const items = [];
  for (const c of conns) {
    const name = c.client?.display_name || "Client", id = c.client_id;
    const mine = prepare((sessions.data || []).filter((s) => s.client_id === id));
    const plan = (states.data || []).find((s) => s.client_id === id)?.plan;
    const add = (it) => items.push({ ...it, clientId: id, name, key: `${id}|${it.key}` });
    if (c.share_progress || c.share_sessions) for (const it of headsUp(c.share_sessions ? mine : [], c.share_progress ? plan : null)) add(it);
    if (c.share_sessions) {
      const lastDate = mine.length ? mine[mine.length - 1].date : null;
      const quiet = (Date.now() - (lastDate || new Date(c.created_at))) / DAY_MS;
      if (quiet > 7) add({ cls: "warn", kind: "No sessions", key: `quiet|${lastDate ? lastDate.getTime() : "none"}`,
        bold: lastDate ? `No session for ${Math.floor(quiet)} days.` : `No sessions since connecting ${ago(c.created_at)}.`, rest: "" });
    }
    for (const m of (unread.data || []).filter((x) => x.connection_id === c.id)) {
      add({ cls: "info", kind: "Message", key: `comment|${m.id}`, bold: `“${m.body.length > 140 ? m.body.slice(0, 140) + "…" : m.body}”`,
        rest: ` ${ago(m.created_at)}${m.target_kind === "session" ? ", on a session" : m.target_kind === "suggestion" ? ", on a suggestion" : ""}.`,
        link: m.target_kind === "session" ? "sessions" : null });
    }
    for (const s of (sugs.data || []).filter((x) => x.client_id === id)) {
      add({ cls: s.status === "accepted" ? "ok" : "plain", kind: s.status === "accepted" ? "Accepted" : "Declined", key: `sug|${s.id}|${s.status}`,
        bold: `${s.status === "accepted" ? "Accepted" : "Declined"} your ${kg(s.weight_kg)} suggestion.`, rest: s.result ? ` ${s.result}` : "", at: s.responded_at });
    }
  }
  const rank = { warn: 0, info: 1, ok: 2, plain: 3 };
  return items.sort((a, b) => rank[a.cls] - rank[b.cls] || a.name.localeCompare(b.name));
}

const openCount = (items) => items.filter((i) => !doneMarks()[i.key]).length;

async function inboxScreen(showDone = false) {
  show(topBar(), h("p", { class: "muted" }, "Loading inbox…"));
  let items;
  try { items = await loadInbox(); } catch (e) { return show(topBar(), h("p", { class: "err" }, e.message)); }
  const marks = doneMarks();
  const open = items.filter((i) => !marks[i.key]), done = items.filter((i) => marks[i.key]);
  const row = (it, isDone) => {
    const el = h("div", { class: `client inbox-row${isDone ? " done" : ""}` },
      h("a", { href: it.lift ? `#client/${it.clientId}/lift/${it.lift}` : it.link ? `#client/${it.clientId}/${it.link}` : `#client/${it.clientId}`, class: "stack", style: "gap:4px;color:inherit;text-decoration:none" },
        h("div", { class: "row" }, h("h3", {}, it.name), pill(it.kind, it.cls)),
        h("div", { class: "small" }, h("b", {}, it.bold), it.rest)),
      h("button", { class: "link", onclick: () => { markDone(it.key, !isDone); inboxScreen(showDone); } }, isDone ? "Undo" : "Done"));
    return el;
  };
  show(topBar(), h("section", { class: "stack" },
    h("h1", {}, "Inbox"),
    seg([["clients", "Clients"], ["inbox", `Inbox${open.length ? ` (${open.length})` : ""}`], ["roster", "Roster"]], "inbox",
      (v) => { location.hash = v === "clients" ? "" : `#${v}`; }),
    items.some((it) => isDemo(it.clientId)) ? h("div", { class: "notice small" }, "This is what your inbox looks like, using the sample client. Invite a client to fill it for real.") : null,
    open.length ? h("div", { class: "clients" }, open.map((it) => row(it, false)))
      : h("div", { class: "card" }, h("p", { class: "muted", style: "margin:0" }, items.length ? "All done. New heads-ups appear here when the numbers change." : "Nothing needs a look. Heads-ups appear here when a client's next miss would lower a weight, effort climbs, or they train less.")),
    done.length ? h("button", { class: "link", style: "align-self:flex-start;padding:0", onclick: () => inboxScreen(!showDone) },
      `${showDone ? "Hide" : "Show"} ${done.length} marked done`) : null,
    showDone && done.length ? h("div", { class: "clients" }, done.map((it) => row(it, true))) : null,
    h("span", { class: "src" }, HEADS_UP_SOURCE + " Messages are clients' unread comments; they clear when you open that client. Done marks are kept on this device.")));
}
