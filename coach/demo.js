// Train Bot coach dashboard: a sample client, shown until a coach has real ones, so a new coach
// can see every screen working. Made up here in the browser; nothing is stored.
"use strict";

const DEMO_ID = "00000000-0000-4000-8000-00000000d3e0";
const DEMO_NAME = "Sample client";
const isDemo = (id) => id === DEMO_ID;

/// Twelve weeks of StrongLifts 5×5, three days a week: squat climbing then stalling with two
/// misses in a row, bench effort rising, one week off.
function demoData() {
  const now = new Date(), mon = mondayOf(now), rows = [];
  const set = (w, reps, target, rpe) => ({ weightKg: w, reps, targetReps: target, rpe, warmup: false, amrap: false });
  let squat = 50, bench = 40, ohp = 30, dead = 70, row = 40, n = 0;
  const dates = [];
  for (let w = 11; w >= 0; w--) {
    if (w === 6) continue; // a week off
    for (const dd of [0, 2, 4]) {
      const date = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 7 * w + dd, 18, 30);
      if (date < now - DAY_MS / 4) dates.push({ date, w });
    }
  }
  for (const { date, w } of dates) {
    {
      const a = n % 2 === 0, exs = [];
      // Squat: steady until the last two sessions, which miss reps.
      const missing = n >= dates.length - 2;
      exs.push({ lift: "squat", name: "Back squat", isTest: false, bestEstimatedMaxKg: squat * (1 + 5 / 30) + 4,
        sets: [1, 2, 3, 4, 5].map((i) => set(squat, missing && i >= 4 ? 3 : 5, 5, i === 5 ? (missing ? 10 : 8) : null)),
        changeKind: missing ? "hold" : "increase", changeText: missing ? "Same weight" : "+2.5 kg",
        reason: missing ? "You missed some reps, so I'm keeping " + squat + " kg for next time." : "All sets done, so I've added 2.5 kg.",
        weightAfterKg: missing ? squat : squat + 2.5 });
      if (!missing && n < dates.length - 3) squat += 2.5;
      if (a) {
        const rpe = n >= dates.length - 2 ? 9 : n >= dates.length - 4 ? 8 : 7;
        exs.push({ lift: "benchPress", name: "Bench press", isTest: false, bestEstimatedMaxKg: bench * (1 + (5 + 10 - rpe) / 30),
          sets: [1, 2, 3, 4, 5].map((i) => set(bench, 5, 5, i === 5 ? rpe : null)), changeKind: "increase", changeText: "+2.5 kg",
          reason: "All sets done, so I've added 2.5 kg.", weightAfterKg: bench + 2.5 });
        bench += n >= dates.length - 6 ? 0 : 2.5;
        exs.push({ lift: "barbellRow", name: "Barbell row", isTest: false, bestEstimatedMaxKg: row * (1 + 5 / 30),
          sets: [1, 2, 3, 4, 5].map(() => set(row, 5, 5, null)), changeKind: "increase", changeText: "+2.5 kg", reason: "All sets done.", weightAfterKg: row + 2.5 });
        row += 2.5;
      } else {
        exs.push({ lift: "overheadPress", name: "Overhead press", isTest: false, bestEstimatedMaxKg: ohp * (1 + 7 / 30),
          sets: [1, 2, 3, 4, 5].map((i) => set(ohp, 5, 5, i === 5 ? 8 : null)), changeKind: "increase", changeText: "+2.5 kg",
          reason: "All sets done, so I've added 2.5 kg.", weightAfterKg: ohp + 2.5 });
        ohp += 2.5;
        exs.push({ lift: "deadlift", name: "Deadlift", isTest: false, bestEstimatedMaxKg: dead * (1 + 7 / 30),
          sets: [set(dead, 5, 5, 8)], changeKind: "increase", changeText: "+5 kg", reason: "All sets done, so I've added 5 kg.", weightAfterKg: dead + 5 });
        dead += 5;
      }
      const id = `00000000-0000-4000-8000-${String(100000000000 + n).slice(-12)}`;
      const volumeKg = exs.reduce((t, e) => t + e.sets.reduce((u, s) => u + s.weightKg * s.reps, 0), 0);
      rows.push({ id, date: date.toISOString(), payload: { id, date: date.toISOString(), name: a ? "Workout A" : "Workout B", isTest: false, volumeKg, exercises: exs } });
      n++;
    }
  }
  rows.reverse(); // newest first, as the database returns them
  const created = new Date(now - 85 * DAY_MS).toISOString();
  const five = (w) => [1, 2, 3, 4, 5].map(() => ({ weightKg: w, reps: 5, amrap: false }));
  const plan = { programmeDaysPerWeek: 3, daysPerWeek: 3, testWeekDone: true, next: { name: "Workout A", isTestDay: false, notes: [], exercises: [
    { lift: "squat", name: "Back squat", isTest: false, label: "5×5", sets: five(squat),
      ahead: { missesInRow: 2, ifDone: { changeKind: "increase", changeText: "+2.5 kg", weightAfterKg: squat + 2.5, reason: "All sets done, so I've added 2.5 kg." },
        ifMissed: { changeKind: "decrease", changeText: "−10%", weightAfterKg: Math.round((squat * 0.9) / 2.5) * 2.5, reason: "Three sessions in a row with missed reps, so I've lowered it by 10% to build back up." } } },
    { lift: "benchPress", name: "Bench press", isTest: false, label: "5×5", sets: five(bench),
      ahead: { missesInRow: 0, ifDone: { changeKind: "increase", changeText: "+2.5 kg", weightAfterKg: bench + 2.5 }, ifMissed: { changeKind: "hold", changeText: "Same weight", weightAfterKg: bench } } },
    { lift: "barbellRow", name: "Barbell row", isTest: false, label: "5×5", sets: five(row),
      ahead: { missesInRow: 0, ifDone: { changeKind: "increase", changeText: "+2.5 kg", weightAfterKg: row + 2.5 }, ifMissed: { changeKind: "hold", changeText: "Same weight", weightAfterKg: row } } }] } };
  const lift = (l, name, w) => ({ lift: l, name, tier: 1, programme: "StrongLifts 5×5", weightKg: w, isTrainingMax: false, paused: false,
    lastTrained: rows[0].date, bestEstimatedMaxKg: Math.round(w * 1.2) });
  const sugAt = new Date(now - 40 * DAY_MS);
  const suggestions = [{ id: "00000000-0000-4000-8000-0000000000a1", lift: "overheadPress", tier: 1, weight_kg: 47.5, note: "Your press looked easy on video. Let's move it on.",
    status: "accepted", created_at: sugAt.toISOString(), responded_at: new Date(+sugAt + DAY_MS).toISOString(), result: "Overhead press: 45 kg → 47.5 kg" }];
  const comments = [
    { id: "c1", author_id: "coach", target_kind: "session", target_id: rows[1].id, body: "Squat looked heavy today. Sleep OK?", created_at: new Date(now - 2 * DAY_MS).toISOString(), read_at: null },
    { id: "c2", author_id: DEMO_ID, target_kind: "session", target_id: rows[1].id, body: "Only 5 hours. Should be better this week.", created_at: new Date(now - 2 * DAY_MS + 3600000).toISOString(), read_at: null },
  ];
  return {
    conn: { data: { id: "demo", share_progress: true, share_sessions: true, created_at: created, client: { display_name: DEMO_NAME } } },
    states: { data: { programme: "StrongLifts 5×5", plan, updated_at: rows[0].date,
      payload: [lift("squat", "Back squat", squat), lift("benchPress", "Bench press", bench), lift("overheadPress", "Overhead press", ohp), lift("deadlift", "Deadlift", dead), lift("barbellRow", "Barbell row", row)] } },
    sessions: { data: rows }, suggestions: { data: suggestions }, comments: { data: comments },
  };
}

const DEMO_NOTE = "This is a sample client, so nothing is sent. Invite a client to do this for real.";

/// The row on the clients screen while a coach has no clients.
function demoRow() {
  return h("a", { class: "client", href: `#client/${DEMO_ID}` },
    h("div", {}, h("h3", {}, DEMO_NAME), h("div", { class: "muted small" }, "StrongLifts 5×5 · made-up training to show you around")),
    h("div", { class: "row" }, h("span", { class: "badge plain" }, "Sample")));
}
