// Train Bot coach dashboard: trends for one client and the roster across clients
// (mockups/coach-trends.html). Everything is worked out here from what clients already share:
// their sessions and lift weights. Loaded before app.js, whose helpers (h, kg, show, topBar,
// attention, store) it uses at call time.
"use strict";

const DAY_MS = 86400000;
const PERIODS = { 4: "4 weeks", 12: "12 weeks", 26: "6 months" };
// Fixed lift identity, validated on the Plan background. Every other lift is "Other" in charts.
const LIFT_COLOURS = { squat: "--squat", deadlift: "--dead", benchPress: "--bench", overheadPress: "--ohp" };
const LIFT_SHORT = { squat: "Squat", deadlift: "Deadlift", benchPress: "Bench", overheadPress: "OHP" };
const MAIN_LIFTS = Object.keys(LIFT_COLOURS);

const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const num = (v, dp = 1) => (Math.round(v * 10 ** dp) / 10 ** dp).toLocaleString("en-GB");
const shortDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function period(weeksAllowed = [4, 12, 26]) {
  const saved = Number(store("tb.period"));
  return weeksAllowed.includes(saved) ? saved : 12;
}

// ---- dates ----
function mondayOf(d) {
  const x = new Date(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate() - ((x.getDay() + 6) % 7));
}
function weekStarts(n) {
  const now = mondayOf(new Date());
  return Array.from({ length: n }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * (n - 1 - i)));
}
const weekIndex = (d, starts) => Math.round((mondayOf(d) - starts[0]) / (7 * DAY_MS));
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// ---- sets ----
const workSets = (ex) => (ex.sets || []).filter((s) => !s.warmup);
const epley = (s) => (s.reps > 0 ? s.weightKg * (1 + (s.reps + (s.rpe != null ? Math.max(0, 10 - s.rpe) : 0)) / 30) : 0);
function topSet(ex) {
  let best = null;
  for (const s of workSets(ex)) if (!best || epley(s) > epley(best)) best = s;
  return best;
}
const estMax = (ex) => ex.bestEstimatedMaxKg || (topSet(ex) ? epley(topSet(ex)) : 0);
const missed = (ex) => workSets(ex).some((s) => !s.amrap && s.targetReps > 0 && s.reps < s.targetReps);
const stop = (t) => String(t).replace(/[.\s]+$/, "");
const setText = (s) => `${num(s.weightKg, 2)} × ${s.reps}${s.amrap ? "+" : ""}`;

/// Sessions oldest first, each with its date as a Date.
function prepare(rows) {
  return (rows || []).map((r) => ({ ...r.payload, date: new Date(r.date) }))
    .sort((a, b) => a.date - b.date);
}
function exercisesOf(sessions, lift) {
  const out = [];
  for (const s of sessions) for (const ex of s.exercises || []) if (ex.lift === lift && !ex.isTest) out.push({ session: s, ex });
  return out;
}
/// Best estimated max per week for one lift; null where the lift wasn't trained.
function weeklyMax(sessions, lift, starts) {
  const v = starts.map(() => null);
  for (const { session, ex } of exercisesOf(sessions, lift)) {
    const i = weekIndex(session.date, starts), m = estMax(ex);
    if (i >= 0 && i < v.length && m > 0) v[i] = Math.max(v[i] ?? 0, m);
  }
  return v;
}
function liftsByUse(sessions) {
  const count = new Map(), names = new Map();
  for (const s of sessions) for (const ex of s.exercises || []) if (!ex.isTest) {
    count.set(ex.lift, (count.get(ex.lift) || 0) + 1); names.set(ex.lift, ex.name);
  }
  return [...count.keys()].sort((a, b) => count.get(b) - count.get(a)).map((lift) => ({ lift, name: names.get(lift), n: count.get(lift) }));
}
/// Sessions done against the plan, over full weeks since the client's first shared session
/// (the week in progress isn't over, so it isn't counted).
function againstPlan(sessions, starts, days) {
  if (!days || !sessions.length) return null;
  const firstWeek = mondayOf(sessions[0].date), thisWeek = mondayOf(new Date());
  let done = 0, planned = 0;
  starts.forEach((st, i) => {
    if (st < firstWeek || st >= thisWeek) return;
    done += sessions.filter((s) => weekIndex(s.date, starts) === i).length;
    planned += days;
  });
  return planned ? { done, planned } : null;
}
const planDays = (plan) => plan?.programmeDaysPerWeek || null;

const first = (v) => v.find((x) => x != null);
const last = (v) => [...v].reverse().find((x) => x != null);

// ---- chart pieces ----
const NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  if (parent) parent.append(e);
  return e;
}
function niceTicks(min, max, n) {
  if (max - min < 1e-9) { min -= 1; max += 1; }
  const span = max - min, mag = 10 ** Math.floor(Math.log10(span / n));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || mag * 10;
  const out = [];
  for (let t = Math.floor(min / step) * step; t <= Math.ceil(max / step) * step + 1e-9; t += step) out.push(+t.toFixed(6));
  return out;
}
const tickEvery = (n) => Math.max(1, Math.ceil(n / 4));
function tipBox(host) { const t = h("div", { class: "ctip" }); host.append(t); return t; }
function placeTip(tip, svg, W, H, cx, top) {
  const r = svg.getBoundingClientRect();
  tip.style.left = `${(cx / W) * 100}%`;
  tip.style.top = `${(top / H) * r.height - 8}px`;
  tip.style.transform = `translate(${cx > W * 0.6 ? "-100%" : cx < W * 0.3 ? "0" : "-50%"}, -100%)`;
  tip.classList.add("on");
}
function tipLine(colour, text) {
  const sw = h("i"); sw.style.background = colour;
  return h("div", {}, sw, text);
}
const noData = (text = "Not enough data yet.") => h("p", { class: "muted small", style: "margin:0" }, text);

/// Line chart: one y axis, 2px lines, quiet grid, labels at line ends, crosshair tooltip.
/// Series values may be null (no data that week); lines join the points either side.
function lineChart({ labels, tipLabels, series, fmt, unit = "", height = 190, ticks = 4, direct = true, markers = [], yPad = 0, endLabelW = 58, label }) {
  const all = series.flatMap((s) => s.v).filter((v) => v != null).concat(markers.map((m) => m.v));
  if (series.every((s) => s.v.filter((v) => v != null).length < 2)) return noData();
  const host = h("div", { class: "chart" });
  const W = 340, H = height, L = 34, R = direct ? endLabelW : 8, T = 10, B = 22;
  const yt = niceTicks(Math.min(...all) - yPad, Math.max(...all) + yPad, ticks), y0 = yt[0], y1 = yt[yt.length - 1];
  const x = (i) => L + (labels.length > 1 ? (i * (W - L - R)) / (labels.length - 1) : (W - L - R) / 2);
  const y = (v) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label || series.map((s) => s.name).join(", ") }, host);
  for (const t of yt) {
    svgEl("line", { x1: L, x2: W - R, y1: y(t), y2: y(t), stroke: cssVar(t === 0 ? "--ink3" : "--grid"), "stroke-width": 1 }, svg);
    svgEl("text", { x: L - 6, y: y(t) + 3.5, "text-anchor": "end", "font-size": 10, fill: cssVar("--ink2") }, svg).textContent = fmt(t);
  }
  const every = tickEvery(labels.length);
  labels.forEach((lab, i) => {
    if ((labels.length - 1 - i) % every === 0) svgEl("text", { x: x(i), y: H - 6, "text-anchor": "middle", "font-size": 10, fill: cssVar("--ink2") }, svg).textContent = lab;
  });
  [...series].reverse().forEach((s) => {
    const d = s.v.map((v, i) => [i, v]).filter(([, v]) => v != null).map(([i, v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    svgEl("path", { d, fill: "none", stroke: s.colour, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round", "stroke-dasharray": s.dash }, svg);
  });
  if (direct) {
    const ends = series.filter((s) => last(s.v) != null).map((s) => {
      const i = s.v.length - 1 - [...s.v].reverse().findIndex((v) => v != null);
      return { s, i, y: y(s.v[i]) };
    }).sort((a, b) => a.y - b.y);
    for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 12) ends[k].y = ends[k - 1].y + 12;
    for (const e of ends) {
      svgEl("circle", { cx: x(e.i), cy: y(e.s.v[e.i]), r: 3.5, fill: e.s.colour, stroke: cssVar("--surface"), "stroke-width": 2 }, svg);
      svgEl("text", { x: x(labels.length - 1) + 7, y: e.y + 3.5, "font-size": 10.5, "font-weight": 600, fill: cssVar("--ink") }, svg).textContent = e.s.short || e.s.name;
    }
  }
  for (const m of markers) svgEl("circle", { cx: x(m.i), cy: y(m.v), r: 5, fill: cssVar("--accent"), stroke: cssVar("--surface"), "stroke-width": 2 }, svg);

  const cross = svgEl("line", { y1: T, y2: H - B, stroke: cssVar("--ink3"), "stroke-width": 1, opacity: 0 }, svg);
  const dots = series.map((s) => svgEl("circle", { r: 4, fill: s.colour, stroke: cssVar("--surface"), "stroke-width": 2, opacity: 0 }, svg));
  const tip = tipBox(host);
  const hit = svgEl("rect", { x: L, y: 0, width: W - L - R, height: H - B, fill: "transparent", style: "cursor:crosshair" }, svg);
  const move = (ev) => {
    const r = svg.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(labels.length - 1, Math.round(((px - L) / (W - L - R)) * (labels.length - 1))));
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("opacity", 1);
    series.forEach((s, k) => {
      const v = s.v[i];
      dots[k].setAttribute("opacity", v == null ? 0 : 1);
      if (v != null) { dots[k].setAttribute("cx", x(i)); dots[k].setAttribute("cy", y(v)); }
    });
    tip.replaceChildren(h("div", { style: "font-weight:700" }, (tipLabels || labels)[i]),
      series.map((s) => tipLine(s.colour, `${s.name} ${s.v[i] == null ? "–" : fmt(s.v[i]) + unit}`)),
      markers.filter((m) => m.i === i).map((m) => h("div", {}, m.text)));
    const vals = series.map((s) => s.v[i]).filter((v) => v != null);
    placeTip(tip, svg, W, H, x(i), vals.length ? Math.min(...vals.map(y)) : T);
  };
  const leave = () => { tip.classList.remove("on"); cross.setAttribute("opacity", 0); dots.forEach((d) => d.setAttribute("opacity", 0)); };
  hit.addEventListener("pointermove", move); hit.addEventListener("pointerdown", move); hit.addEventListener("pointerleave", leave);
  return host;
}

/// Stacked weekly bars with a 2px gap between segments and rounded tops.
function stackedBars({ labels, tipLabels, keys, values, unit, label }) {
  const totals = labels.map((_, i) => keys.reduce((a, k) => a + values[k.key][i], 0));
  if (!totals.some((t) => t > 0)) return noData();
  const host = h("div", { class: "chart" });
  const W = 340, H = 180, L = 34, R = 6, T = 10, B = 22, n = labels.length;
  const yt = niceTicks(0, Math.max(...totals), 4), y1 = yt[yt.length - 1];
  const bw = (W - L - R) / n, gap = n > 14 ? 2 : 5;
  const y = (v) => T + (H - T - B) * (1 - v / y1);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label }, host);
  for (const t of yt) {
    svgEl("line", { x1: L, x2: W - R, y1: y(t), y2: y(t), stroke: cssVar(t === 0 ? "--ink3" : "--grid") }, svg);
    svgEl("text", { x: L - 6, y: y(t) + 3.5, "text-anchor": "end", "font-size": 10, fill: cssVar("--ink2") }, svg).textContent = num(t);
  }
  const tip = tipBox(host), every = tickEvery(n);
  labels.forEach((lab, i) => {
    const x0 = L + i * bw + gap / 2, wdt = bw - gap;
    let acc = 0;
    const present = keys.filter((k) => values[k.key][i] > 0);
    present.forEach((k, j) => {
      const v = values[k.key][i], top = y(acc + v), hgt = Math.max(0, y(acc) - top - (j ? 2 : 0));
      if (j === present.length - 1) {
        const r = Math.min(4, hgt, wdt / 2);
        svgEl("path", { d: `M${x0},${top + hgt} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + wdt - r} Q${x0 + wdt},${top} ${x0 + wdt},${top + r} V${top + hgt} Z`, fill: k.colour }, svg);
      } else svgEl("rect", { x: x0, y: top, width: wdt, height: hgt, fill: k.colour }, svg);
      acc += v;
    });
    if ((n - 1 - i) % every === 0) svgEl("text", { x: x0 + wdt / 2, y: H - 6, "text-anchor": "middle", "font-size": 10, fill: cssVar("--ink2") }, svg).textContent = lab;
    const hit = svgEl("rect", { x: L + i * bw, y: 0, width: bw, height: H - B, fill: "transparent" }, svg);
    const showTip = () => {
      tip.replaceChildren(h("div", { style: "font-weight:700" }, tipLabels[i]),
        keys.filter((k) => values[k.key][i] > 0).map((k) => tipLine(k.colour, `${k.name} ${num(values[k.key][i])} ${unit}`)),
        h("div", { style: "font-weight:700" }, `Total ${num(totals[i])} ${unit}`));
      placeTip(tip, svg, W, H, x0 + wdt / 2, y(totals[i]));
    };
    hit.addEventListener("pointerenter", showTip); hit.addEventListener("pointerdown", showTip);
    hit.addEventListener("pointerleave", () => tip.classList.remove("on"));
  });
  return host;
}

function sparkline(v, colour, label) {
  const pts = v.map((x, i) => [i, x]).filter(([, x]) => x != null);
  const W = 84, H = 40, vals = pts.map(([, x]) => x), min = Math.min(...vals), max = Math.max(...vals);
  const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label });
  const xs = (i) => 3 + (i * (W - 6)) / Math.max(1, v.length - 1), ys = (x) => 4 + (H - 8) * (1 - (x - min) / (max - min || 1));
  svgEl("path", { d: pts.map(([i, x], k) => `${k ? "L" : "M"}${xs(i)},${ys(x)}`).join(""), fill: "none", stroke: colour, "stroke-width": 2, "stroke-linejoin": "round" }, svg);
  const [li, lv] = pts[pts.length - 1];
  svgEl("circle", { cx: xs(li), cy: ys(lv), r: 3, fill: colour }, svg);
  return svg;
}

function legend(items) {
  return h("div", { class: "legend" }, items.map((it) => {
    const sw = h("i", { class: it.line ? "line" : null });
    sw.style.background = it.dash ? `repeating-linear-gradient(90deg,${it.colour} 0 ${it.dash[0]}px,transparent ${it.dash[0]}px ${it.dash[0] + it.dash[1]}px)` : it.colour;
    if (it.dot) sw.style.borderRadius = "50%";
    return h("span", {}, sw, it.name);
  }));
}

function chips(options, current, onPick) {
  return h("div", { class: "chips", role: "group", "aria-label": "Time period" }, Object.entries(options).map(([value, text]) =>
    h("button", { type: "button", class: String(value) === String(current) ? "on" : null, "aria-pressed": String(String(value) === String(current)),
      onclick: () => onPick(value) }, text)));
}
function seg(options, current, onPick) {
  return h("div", { class: "seg", role: "group" }, options.map(([value, text]) =>
    h("button", { type: "button", class: value === current ? "on" : null, "aria-pressed": String(value === current), onclick: () => onPick(value) }, text)));
}
const tile = (eyebrow, value, small, sub) => h("div", { class: "tile" },
  h("span", { class: "eyebrow" }, eyebrow), h("span", { class: "v" }, value, small ? h("small", {}, small) : null), sub ? h("span", { class: "muted small" }, sub) : null);
const pill = (text, cls) => h("span", { class: `badge ${cls}` }, text);

// ---- one client: status, facts ----

/// Train Bot's own signals for a lift, newest first: paused, lowered, missed reps twice, then the trend.
function liftStatus(sessions, lift, liftState, weekly) {
  if (liftState?.paused) return ["Paused", "warn"];
  const recent = exercisesOf(sessions, lift).slice(-2);
  const latest = recent[recent.length - 1]?.ex;
  if (latest?.changeKind === "decrease") return ["Weight lowered", "warn"];
  if (recent.length === 2 && recent.every((r) => missed(r.ex))) return ["Missed reps twice", "warn"];
  const a = first(weekly), b = last(weekly);
  if (a && b && b > a * 1.01) return ["Progressing", "ok"];
  return ["Holding", "plain"];
}

/// Plain facts about this week, from the shared sessions only.
function weekFacts(sessions, name, plan) {
  const monday = mondayOf(new Date()), lastMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7);
  const thisWeek = sessions.filter((s) => s.date >= monday), lastWeek = sessions.filter((s) => s.date >= lastMonday && s.date < monday);
  const facts = [];
  const days = thisWeek.map((s) => s.date.toLocaleDateString("en-GB", { weekday: "short" }));
  const target = planDays(plan), of = target ? ` of ${target}` : "";
  facts.push(thisWeek.length
    ? { icon: "✓", cls: "ok", bold: `${thisWeek.length}${of} session${(target || thisWeek.length) > 1 ? "s" : ""}`, rest: ` this week (${days.join(", ")}). ${lastWeek.length}${of} last week.` }
    : { icon: "!", cls: "warn", bold: "No sessions yet this week.", rest: ` ${lastWeek.length}${of} last week.` });
  // One line per lift and kind: its best-yet, its latest change down, missed reps, harder at the same load.
  const before = sessions.filter((x) => x.date < monday);
  for (const { lift } of liftsByUse(thisWeek)) {
    const rows = exercisesOf(thisWeek, lift), name = rows[0].ex.name;
    const prev = exercisesOf(before, lift).map((r) => estMax(r.ex)), best = prev.length ? Math.max(...prev) : null;
    const m = Math.max(...rows.map((r) => estMax(r.ex)));
    if (best && m >= best + 1) facts.push({ icon: "↑", cls: "ok", bold: `${name} estimated max ${num(m, 0)} kg`, rest: `, up ${num(m - best)} kg on their best before this week.` });
    const down = [...rows].reverse().find((r) => r.ex.changeKind === "decrease" || r.ex.changeKind === "paused");
    if (down) facts.push({ icon: "↓", cls: "warn", bold: `${name}: ${down.ex.changeText}`, rest: down.ex.reason ? `. ${stop(down.ex.reason)}.` : "." });
    const misses = rows.filter((r) => missed(r.ex));
    if (misses.length && !down) facts.push({ icon: "!", cls: "warn", bold: `${name} missed reps`, rest: ` on ${misses.map((r) => day(r.session.date)).join(" and ")}.` });
    for (const { session, ex } of [...rows].reverse()) {
      const top = topSet(ex);
      if (top?.rpe == null) continue;
      const earlier = [...exercisesOf(sessions.filter((x) => x.date < session.date), lift)].reverse()
        .map((r) => topSet(r.ex)).find((t) => t && t.weightKg === top.weightKg && t.reps === top.reps && t.rpe != null);
      if (earlier && top.rpe - earlier.rpe >= 1.5) facts.push({ icon: "!", cls: "warn", bold: `${name} ${setText(top)} at RPE ${top.rpe}`, rest: `. It was RPE ${earlier.rpe} at the same weight and reps.` });
      break; // latest RPE'd top set only
    }
  }
  return h("div", { class: "card" },
    h("div", { class: "row spread" }, h("h2", {}, "This week"), h("span", { class: "muted small" }, `from ${shortDate(monday)}`)),
    h("div", {}, facts.map((f) => h("div", { class: "fact" }, h("span", { class: `ic badge ${f.cls}` }, f.icon), h("span", {}, h("b", {}, f.bold), f.rest)))),
    h("span", { class: "src" }, `Worked out from ${name}'s shared sessions using Train Bot's rules. No advice added.`));
}

/// What the client's phone will give them next time they train.
function nextWorkoutCard(plan) {
  const w = plan.next;
  if (!w) return null;
  const kgs = (x) => `${Number(x).toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;
  const setsText = (sets) => {
    const groups = [];
    for (const s of sets) {
      const g = groups[groups.length - 1], label = `${s.reps}${s.amrap ? "+" : ""}`;
      if (g && g.w === s.weightKg && g.label === label) g.n++; else groups.push({ w: s.weightKg, label, n: 1 });
    }
    return groups.map((g) => `${g.n}×${g.label} @ ${kgs(g.w)} kg`).join(", ");
  };
  return h("div", { class: "card next" },
    h("div", { class: "row spread" }, h("h2", {}, "Next workout"), h("span", { class: "muted small" }, w.isTestDay ? "test day" : w.name)),
    (w.exercises || []).map((ex) => h("div", { class: "ex" },
      h("div", {}, h("b", {}, ex.name), ex.label ? h("div", { class: "muted small" }, ex.label) : null),
      h("div", { class: "sets small", style: "text-align:right" }, ex.isTest || !ex.sets.length ? "Finds the weight on the day" : setsText(ex.sets)),
      aheadLine(ex))),
    (w.notes || []).length ? h("div", { class: "muted small" }, w.notes.join(" ")) : null,
    h("span", { class: "src" }, "As planned on the client's phone at their last sync. A suggestion you send changes it once they accept."));
}

// ---- one client: Trends tab ----
function trendsView(d, rerender) {
  if (!d.c.share_sessions) return [h("p", { class: "muted" }, "This client isn't sharing sessions, so there are no trends to show.")];
  const weeks = period(), starts = weekStarts(weeks), since = starts[0];
  const inPeriod = d.sessions.filter((s) => s.date >= since);
  const labels = starts.map(shortDate), tipLabels = starts.map((s) => `w/c ${shortDate(s)}`);
  const pick = chips(PERIODS, weeks, (v) => { store("tb.period", v); rerender(); });
  if (!inPeriod.length) return [pick, h("p", { class: "muted" }, `No sessions in the last ${PERIODS[weeks]}.`)];

  const used = liftsByUse(inPeriod);
  const charted = (used.some((u) => MAIN_LIFTS.includes(u.lift)) ? MAIN_LIFTS.filter((l) => used.some((u) => u.lift === l)) : used.slice(0, 4).map((u) => u.lift));
  const colourOf = (lift, k) => cssVar(LIFT_COLOURS[lift] || Object.values(LIFT_COLOURS)[k]);
  const nameOf = (lift) => used.find((u) => u.lift === lift)?.name || lift;
  const weekly = Object.fromEntries(used.map((u) => [u.lift, weeklyMax(inPeriod, u.lift, starts)]));

  // Tiles
  const headline = charted[0], hv = weekly[headline];
  const changes = inPeriod.flatMap((s) => s.exercises || []).filter((e) => e.changeKind === "increase" || e.changeKind === "decrease");
  const ups = changes.filter((e) => e.changeKind === "increase").length;
  const rpes = inPeriod.flatMap((s) => (s.exercises || []).map((e) => topSet(e)?.rpe)).filter((r) => r != null);
  const tiles = h("div", { class: "tiles" },
    (() => {
      const vs = againstPlan(inPeriod, starts, planDays(d.plan));
      return vs ? tile("Sessions", String(vs.done), `of ${vs.planned}`, `${Math.round((vs.done / vs.planned) * 100)}% of planned, full weeks`)
        : tile("Sessions", String(inPeriod.length), null, `${num(inPeriod.length / weeks)} a week on average`);
    })(),
    first(hv) && last(hv) ? tile(`${LIFT_SHORT[headline] || nameOf(headline)} est. max`, `${last(hv) - first(hv) >= 0 ? "+" : "−"}${num(Math.abs(last(hv) - first(hv)), 0)}`, "kg", `${num(first(hv), 0)} → ${num(last(hv), 0)} kg`) : tile("Est. max", "–"),
    tile("Top-set RPE", rpes.length ? num(rpes.reduce((a, b) => a + b, 0) / rpes.length) : "–", null, rpes.length ? "average, all lifts" : "none logged"),
    tile("Weight changes", String(changes.length), null, `${ups} up · ${changes.length - ups} down`));

  // Indexed estimated max, with a table view
  const series = charted.map((lift, k) => {
    const v = weekly[lift], base = first(v);
    return { name: nameOf(lift), short: LIFT_SHORT[lift] || nameOf(lift), colour: colourOf(lift, k), v: v.map((x) => (x == null ? null : ((x - base) / base) * 100)) };
  });
  const view = store("tb.indexView") === "table" ? "table" : "chart";
  const table = h("div", { style: "overflow-x:auto" }, h("table", { class: "t" },
    h("thead", {}, h("tr", {}, h("th", {}, "Week"), charted.map((l) => h("th", { class: "n" }, LIFT_SHORT[l] || nameOf(l))))),
    h("tbody", {}, [...starts.keys()].reverse().map((i) => h("tr", {}, h("td", {}, tipLabels[i]),
      charted.map((l) => h("td", { class: "n" }, weekly[l][i] == null ? "–" : num(weekly[l][i], 0))))))));
  const indexCard = h("div", { class: "card" },
    h("div", { class: "row spread" }, h("h2", {}, "Estimated max, change"), h("span", { class: "muted small" }, view === "table" ? "kg, best each week" : "% since the first week")),
    seg([["chart", "Chart"], ["table", "Table"]], view, (v) => { store("tb.indexView", v); rerender(); }),
    view === "table" ? table : lineChart({ labels, tipLabels, series, fmt: (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v)) + "%",
      label: "Estimated max change since the first week, by lift" }),
    view === "table" ? null : legend(series.map((s) => ({ name: s.name, colour: s.colour, line: true }))),
    h("span", { class: "src" }, "From shared sessions: the best estimated max each week (Epley, as Train Bot works it out)."));

  // Lifts, each opening its deep dive
  const liftList = h("div", { class: "clients" }, used.map((u) => {
    const [text, cls] = liftStatus(inPeriod, u.lift, d.lifts.find((l) => l.lift === u.lift && l.tier === 1), weekly[u.lift]);
    return h("a", { class: "client", href: `#client/${d.clientId}/lift/${u.lift}` },
      h("div", {}, h("h3", {}, u.name), h("div", { class: "muted small" }, `${u.n} session${u.n > 1 ? "s" : ""} · est. max ${last(weekly[u.lift]) ? num(last(weekly[u.lift]), 0) + " kg" : "–"}`)),
      h("div", { class: "row" }, pill(text, cls), h("span", { class: "muted", "aria-hidden": "true" }, "›")));
  }));

  // Weekly volume, stacked by lift
  const keys = charted.map((lift, k) => ({ key: lift, name: nameOf(lift), colour: colourOf(lift, k) }));
  const values = Object.fromEntries(keys.map((k) => [k.key, starts.map(() => 0)]));
  values.other = starts.map(() => 0);
  for (const s of inPeriod) {
    const i = weekIndex(s.date, starts);
    if (i < 0 || i >= weeks) continue;
    for (const ex of s.exercises || []) {
      const t = workSets(ex).reduce((a, x) => a + x.weightKg * x.reps, 0) / 1000;
      (values[ex.lift] || values.other)[i] += t;
    }
  }
  if (values.other.some((v) => v > 0)) keys.push({ key: "other", name: "Other lifts", colour: cssVar("--ink3") });
  const volCard = h("div", { class: "card" },
    h("div", { class: "row spread" }, h("h2", {}, "Weekly volume"), h("span", { class: "muted small" }, "tonnes lifted")),
    stackedBars({ labels, tipLabels, keys, values, unit: "t", label: "Weekly volume by lift" }),
    legend(keys.map((k) => ({ name: k.name, colour: k.colour }))),
    h("span", { class: "src" }, "Working sets only, weight × reps."));

  return [pick, tiles, indexCard, h("h2", {}, "Lifts"), liftList, volCard, consistencyCard(inPeriod, starts, planDays(d.plan))];
}

function consistencyCard(sessions, starts, days) {
  const today = new Date(), thisWeek = mondayOf(today), firstWeek = sessions.length ? mondayOf(sessions[0].date) : null;
  const cal = h("div", { class: "cal" }, h("span"), ["M", "T", "W", "T", "F", "S", "S"].map((x) => h("span", { class: "h" }, x)), h("span", { class: "h" }, days ? "Done" : ""));
  for (const st of starts) {
    cal.append(h("span", {}, shortDate(st)));
    for (let k = 0; k < 7; k++) {
      const day = new Date(st.getFullYear(), st.getMonth(), st.getDate() + k);
      const done = sessions.filter((s) => sameDay(s.date, day));
      cal.append(h("span", { class: `c${done.length ? " done" : ""}${day > today ? " future" : ""}`,
        title: `${day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}: ${done.length ? done.map((s) => s.name).join(", ") : "no session"}` }));
    }
    // Sessions that week against the plan; short weeks in caution with the numbers, not colour alone.
    const n = sessions.filter((s) => mondayOf(s.date).getTime() === st.getTime()).length;
    const counted = days && firstWeek && st >= firstWeek;
    cal.append(h("span", { class: `wk${counted && st < thisWeek && n < days ? " short" : ""}` }, counted ? `${n}/${days}` : n ? String(n) : ""));
  }
  // Longest gap between two sessions, and the days they usually train.
  const dayNo = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
  const dates = sessions.map((s) => s.date);
  let gap = 0;
  for (let i = 1; i < dates.length; i++) gap = Math.max(gap, dayNo(dates[i]) - dayNo(dates[i - 1]) - 1);
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dates) counts[(d.getDay() + 6) % 7]++;
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const usual = counts.map((n, i) => [n, i]).filter(([n]) => n >= Math.max(2, starts.length / 3)).map(([, i]) => names[i]);
  return h("div", { class: "card" },
    h("div", { class: "row spread" }, h("h2", {}, "Consistency"), h("span", { class: "muted small" }, `${starts.length} weeks`)),
    cal,
    h("div", { class: "ckey" }, h("span", {}, h("i", { class: "c done" }), "Trained"), h("span", {}, h("i", { class: "c" }), "No session"),
      days ? h("span", {}, `Done: sessions of the ${days} a week the programme plans`) : null),
    h("div", { class: "tiles" },
      h("div", { class: "tile in" }, h("span", { class: "eyebrow" }, "Longest gap"), h("span", { class: "v" }, String(Math.max(0, gap)), h("small", {}, "days"))),
      h("div", { class: "tile in" }, h("span", { class: "eyebrow" }, "Usual days"), h("span", { class: "v", style: "font-size:18px" }, usual.join(" ") || "–"))));
}

// ---- one lift in depth ----
function liftView(d, lift, rerender) {
  const weeks = period(), starts = weekStarts(weeks), since = starts[0];
  const inPeriod = d.sessions.filter((s) => s.date >= since);
  const rows = exercisesOf(inPeriod, lift);
  const state = d.lifts.find((l) => l.lift === lift && l.tier === 1);
  const name = rows[0]?.ex.name || exercisesOf(d.sessions, lift)[0]?.ex.name || state?.name || "This lift";
  const weekly = weeklyMax(inPeriod, lift, starts);
  const [statusText, statusCls] = liftStatus(inPeriod, lift, state, weekly);
  const labels = starts.map(shortDate), tipLabels = starts.map((s) => `w/c ${shortDate(s)}`);
  const colour = cssVar(LIFT_COLOURS[lift] || "--ink");
  const head = [h("a", { href: `#client/${d.clientId}/trends`, class: "back" }, "‹ Trends"),
    h("div", { class: "row spread" }, h("h1", {}, name), pill(statusText, statusCls)),
    chips(PERIODS, weeks, (v) => { store("tb.period", v); rerender(); })];
  if (!rows.length) return [...head, h("p", { class: "muted" }, `Nothing logged in the last ${PERIODS[weeks]}.`)];

  // Weight Train Bot set after each session, last one in each week.
  const weightName = state?.isTrainingMax ? "Training max" : "Working weight";
  const set = starts.map(() => null);
  for (const { session, ex } of rows) if (ex.weightAfterKg) set[weekIndex(session.date, starts)] = ex.weightAfterKg;
  const markers = d.suggestions.filter((s) => s.lift === lift && s.status === "accepted" && s.responded_at && new Date(s.responded_at) >= since)
    .map((s) => ({ i: weekIndex(s.responded_at, starts), v: Number(s.weight_kg), text: `Your suggestion accepted: ${kg(s.weight_kg)}` }))
    .filter((m) => m.i >= 0 && m.i < weeks);
  const chartCard = h("div", { class: "card" },
    h("div", { class: "row spread" }, h("h2", {}, "Estimated max"), h("span", { class: "muted small" }, "kg")),
    lineChart({ labels, tipLabels, fmt: (v) => num(v), unit: " kg", height: 180, endLabelW: 44, markers,
      series: [{ name: "Est. max", short: last(weekly) ? num(last(weekly), 0) : "", colour, v: weekly },
        { name: weightName, short: last(set) ? num(last(set)) : "", colour: cssVar("--ink3"), v: set, dash: "4 3" }] }),
    legend([{ name: "Estimated max", colour, line: true }, { name: weightName, colour: cssVar("--ink3"), line: true, dash: [4, 3] },
      markers.length ? { name: "Your suggestion", colour: cssVar("--accent"), dot: true } : null].filter(Boolean)));

  const topRows = [...rows].reverse().slice(0, 8).map(({ session, ex }) => ({ session, ex, top: topSet(ex) })).filter((r) => r.top);
  const topCard = h("div", { class: "card" }, h("h2", {}, "Top sets"), h("div", { style: "overflow-x:auto" }, h("table", { class: "t" },
    h("thead", {}, h("tr", {}, h("th", {}, "Date"), h("th", {}, "Set"), h("th", { class: "n" }, "RPE"), h("th", { class: "n" }, "Est. max"))),
    h("tbody", {}, topRows.map((r, k) => h("tr", {}, h("td", {}, day(r.session.date)), h("td", {}, setText(r.top) + (!r.top.amrap && r.top.reps < r.top.targetReps ? ` (needed ${r.top.targetReps})` : "")),
      h("td", { class: "n" }, r.top.rpe ?? "–"), h("td", { class: "n" }, k === 0 ? h("b", {}, num(estMax(r.ex), 0)) : num(estMax(r.ex), 0))))))));

  // What Train Bot changed, and sessions with missed reps.
  const events = [];
  for (const { session, ex } of rows) {
    if (ex.changeKind && ex.changeKind !== "hold") {
      const up = ex.changeKind === "increase";
      events.push({ date: session.date, k: up ? "k-up" : ex.changeKind === "newScheme" ? "k-coach" : "k-down", mark: up ? "↑" : ex.changeKind === "newScheme" ? "→" : "↓",
        text: [`${ex.changeText}${ex.weightAfterKg ? `, now ${kg(ex.weightAfterKg)}` : ""}`, ex.reason && stop(ex.reason)].filter(Boolean).join(". ") + "." });
    }
    if (missed(ex)) {
      const short = workSets(ex).find((x) => !x.amrap && x.targetReps > 0 && x.reps < x.targetReps);
      events.push({ date: session.date, k: "k-miss", mark: "–", text: `${setText(short)}, needed ${short.targetReps}${short.rpe != null ? `. RPE ${short.rpe}` : ""}.` });
    }
  }
  for (const s of d.suggestions.filter((x) => x.lift === lift && x.status === "accepted" && new Date(x.responded_at) >= since))
    events.push({ date: new Date(s.responded_at), k: "k-coach", mark: "C", text: `Your suggestion of ${kg(s.weight_kg)} accepted.${s.result ? " " + s.result : ""}` });
  events.sort((a, b) => b.date - a.date);
  const timeline = h("div", { class: "card" }, h("h2", {}, "What changed"),
    events.length ? h("div", { class: "timeline" }, events.slice(0, 12).map((e) =>
      h("div", { class: "ev" }, h("span", { class: "d" }, shortDate(e.date)), h("span", { class: `k ${e.k}`, "aria-hidden": "true" }, e.mark), h("span", {}, e.text))))
      : noData("Train Bot kept the same weight in this period."));

  // Effort at the most repeated top set (weight × reps), when it has at least 3 RPEs.
  const byLoad = new Map();
  for (const { session, ex } of rows) {
    const t = topSet(ex);
    if (t?.rpe == null) continue;
    const key = `${t.weightKg}|${t.reps}`;
    if (!byLoad.has(key)) byLoad.set(key, []);
    byLoad.get(key).push({ date: session.date, rpe: t.rpe, t });
  }
  const repeat = [...byLoad.values()].filter((v) => v.length >= 3).sort((a, b) => b.length - a.length || b[b.length - 1].date - a[a.length - 1].date)[0];
  const rpeCard = repeat ? (() => {
    const pts = repeat.slice(-6);
    return h("div", { class: "card" }, h("h2", {}, `Effort at ${setText(pts[0].t)}`),
      lineChart({ labels: pts.map((p) => shortDate(p.date)), series: [{ name: "RPE", colour, v: pts.map((p) => p.rpe) }],
        fmt: (v) => num(v), height: 120, ticks: 3, direct: false, yPad: 0.5, label: `RPE at ${setText(pts[0].t)}` }),
      h("span", { class: "src" }, `RPE on the top set, the last ${pts.length} times at this weight and reps.`));
  })() : null;

  return [...head, chartCard, nextTimeCard(d.plan, lift), topCard, timeline, rpeCard];
}

// ---- roster: every client ----
async function rosterScreen() {
  show(topBar(), h("p", { class: "muted" }, "Loading roster…"));
  const weeks = period([4, 12]), starts = weekStarts(weeks), since = starts[0];
  const { data: conns, error } = await db.from("connections")
    .select("id, client_id, share_progress, share_sessions, created_at, client:profiles!connections_client_id_fkey(display_name)")
    .eq("coach_id", me.id).eq("status", "active").order("created_at");
  if (error) return show(topBar(), h("p", { class: "err" }, error.message));
  const ids = conns.map((c) => c.client_id);
  const [sessions, sugs, states] = ids.length ? await Promise.all([
    db.from("shared_sessions").select("client_id, date, payload").in("client_id", ids).gte("date", since.toISOString()).order("date").limit(2000),
    db.from("suggestions").select("client_id, status, created_at").eq("coach_id", me.id).gte("created_at", since.toISOString()),
    db.from("shared_lift_states").select("client_id, plan").in("client_id", ids),
  ]) : [{ data: [] }, { data: [] }, { data: [] }];
  const lift = MAIN_LIFTS.includes(store("tb.rosterLift")) ? store("tb.rosterLift") : "squat";
  const rerender = () => rosterScreen();

  const clients = conns.map((c) => {
    const rows = (sessions.data || []).filter((s) => s.client_id === c.client_id);
    const mine = prepare(rows);
    const lastRow = rows.reduce((a, r) => (!a || new Date(r.date) > new Date(a.date) ? r : a), null);
    const a = !c.share_sessions ? { text: "Not sharing sessions", cls: "plain" }
      : lastRow ? attention({ ...c, lastSession: lastRow })
      : new Date(c.created_at) > since ? { text: "No sessions yet", cls: "info" } : { text: `No session in ${PERIODS[weeks]}`, cls: "warn" };
    const plan = (states.data || []).find((s) => s.client_id === c.client_id)?.plan;
    return { ...c, name: c.client?.display_name || "Client", sessions: mine, flag: a, weekly: weeklyMax(mine, lift, starts),
             vs: againstPlan(mine, starts, planDays(plan)) };
  });
  const rank = { warn: 0, info: 1, plain: 2, ok: 3 };
  clients.sort((a, b) => rank[a.flag.cls] - rank[b.flag.cls] || a.name.localeCompare(b.name));
  const thisWeek = clients.filter((c) => c.sessions.some((s) => s.date >= mondayOf(new Date()))).length;
  const needLook = clients.filter((c) => c.flag.cls === "warn").length;
  const most = Math.max(1, ...clients.map((c) => c.sessions.length));
  const liftName = { squat: "Squat", deadlift: "Deadlift", benchPress: "Bench press", overheadPress: "Overhead press" }[lift];

  const list = clients.length ? h("div", { class: "clients" }, clients.map((c) => {
    const pts = c.weekly.filter((v) => v != null);
    const bar = h("div", { class: "bar" }, h("i", { style: `width:${Math.min(100, c.vs ? (c.vs.done / c.vs.planned) * 100 : (c.sessions.length / most) * 100)}%` }));
    return h("a", { class: "client roster-row", href: `#client/${c.client_id}/trends` },
      h("div", { class: "stack", style: "gap:5px" }, h("h3", {}, c.name), pill(c.flag.text, c.flag.cls),
        h("div", { class: "muted small" }, c.vs ? `Sessions ${c.vs.done} of ${c.vs.planned} planned` : `${c.sessions.length} session${c.sessions.length === 1 ? "" : "s"} in ${PERIODS[weeks]}`), bar),
      h("div", { class: "spark" }, pts.length >= 2
        ? [sparkline(c.weekly, cssVar(LIFT_COLOURS[lift]), `${c.name} ${liftName.toLowerCase()} estimated max ${num(pts[0], 0)} to ${num(pts[pts.length - 1], 0)} kg`),
          h("div", { class: "muted small", style: "text-align:right" }, `${num(pts[0], 0)} → ${num(pts[pts.length - 1], 0)} kg`)]
        : h("div", { class: "muted small" }, "Not enough data yet")));
  })) : h("div", { class: "card" }, h("p", { class: "muted", style: "margin:0" }, "No clients yet."));

  // One lift across clients, indexed. Ink tones and dashes tell clients apart (lift colours mean lifts).
  const tones = [["--ink", null], ["--ink2", "5 3"], ["--ink3", "1.5 3"], ["--ink2", "8 3 2 3"]];
  const compared = clients.filter((c) => c.weekly.filter((v) => v != null).length >= 2)
    .sort((a, b) => b.sessions.length - a.sessions.length).slice(0, 4);
  const series = compared.map((c, k) => {
    const base = first(c.weekly);
    return { name: c.name, colour: cssVar(tones[k][0]), dash: tones[k][1], v: c.weekly.map((x) => (x == null ? null : ((x - base) / base) * 100)) };
  });
  const left = clients.filter((c) => !compared.includes(c)).map((c) => c.name);
  const labels = starts.map(shortDate), tipLabels = starts.map((s) => `w/c ${shortDate(s)}`);
  const compare = h("div", { class: "card" },
    h("div", { class: "row spread" }, h("h2", {}, `${liftName} estimated max`), h("span", { class: "muted small" }, "% since first week")),
    chips({ squat: "Squat", benchPress: "Bench", deadlift: "Deadlift", overheadPress: "OHP" }, lift, (v) => { store("tb.rosterLift", v); rerender(); }),
    series.length ? lineChart({ labels, tipLabels, series, height: 170, endLabelW: 56, fmt: (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v)) + "%",
      label: `${liftName} estimated max change by client` }) : noData(`No client has two weeks of ${liftName.toLowerCase()} yet.`),
    series.length ? legend(series.map((s, k) => ({ name: s.name, colour: s.colour, line: true, dash: tones[k][1] ? tones[k][1].split(" ").slice(0, 2).map(Number) : null }))) : null,
    left.length && series.length ? h("span", { class: "src" }, `Not shown: ${left.join(", ")} (fewer than two weeks of ${liftName.toLowerCase()}${compared.length === 4 ? ", or over four clients" : ""}).`) : null);

  const sugRows = clients.map((c) => {
    const mine = (sugs.data || []).filter((s) => s.client_id === c.client_id);
    return { name: c.name, sent: mine.length, accepted: mine.filter((s) => s.status === "accepted").length,
      declined: mine.filter((s) => s.status === "declined").length, waiting: mine.filter((s) => s.status === "proposed").length };
  }).filter((r) => r.sent);
  const sugCard = sugRows.length ? h("div", { class: "card" }, h("h2", {}, `Suggestions, ${PERIODS[weeks]}`),
    h("div", { style: "overflow-x:auto" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, h("th", {}, "Client"), h("th", { class: "n" }, "Sent"), h("th", { class: "n" }, "Accepted"), h("th", { class: "n" }, "Declined"), h("th", { class: "n" }, "Waiting"))),
      h("tbody", {}, sugRows.map((r) => h("tr", {}, h("td", {}, r.name), h("td", { class: "n" }, r.sent), h("td", { class: "n" }, r.accepted), h("td", { class: "n" }, r.declined), h("td", { class: "n" }, r.waiting))))))) : null;

  show(topBar(), h("section", { class: "stack" },
    h("h1", {}, "Roster"),
    seg([["clients", "Clients"], ["inbox", "Inbox"], ["roster", "Roster"]], "roster", (v) => { location.hash = v === "clients" ? "" : `#${v}`; }),
    chips({ 4: "4 weeks", 12: "12 weeks" }, weeks, (v) => { store("tb.period", v); rerender(); }),
    h("div", { class: "tiles" },
      tile("Clients", String(clients.length), null, `${thisWeek} trained this week`),
      tile("Need a look", String(needLook), null, needLook ? "sorted to the top" : "nobody flagged")),
    list,
    h("span", { class: "src" }, `Bar: sessions done of planned over full weeks (or, for clients on an older app, against your busiest client). Line: ${liftName.toLowerCase()} estimated max, each client on their own scale.`),
    compare, sugCard));
}
