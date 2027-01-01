// The study timer's answers for a page, at any moment of a focus: 25 minutes need not go by. What a page asks for is done as the server does it.
/** `left` seconds of a focus (or a `break`) of `length`; `setup` goes to `app.open`, `asked` are the actions that came. */
export function fakeTimer({ left = 1500, length = 1500, rest = 300, phase = "focus", status = "running" } = {}) {
  const settings = { revision: 1, timezone: "UTC", focus_seconds: length, short_break_seconds: rest, sound: true, notifications: true };
  const timer = { revision: 1, status, phase, phase_id: "p1", session_id: "s1", completed_at: null, completed_phase_id: phase === "focus" ? null : "p0", completed_phase: phase === "focus" ? null : "focus",
    remaining: left, duration_seconds: phase === "focus" ? length : rest, cycle: 0, notes: "" };
  const asked = [];
  let since = Date.now(), phases = 1;
  const now = () => (timer.status === "running" ? Math.max(0, timer.remaining - (Date.now() - since) / 1000) : timer.remaining);
  const begin = (next) => { Object.assign(timer, { phase: next, phase_id: `p${++phases}`, remaining: next === "focus" ? settings.focus_seconds : settings.short_break_seconds, duration_seconds: next === "focus" ? settings.focus_seconds : settings.short_break_seconds }); since = Date.now(); };
  const answer = () => {
    if (timer.status === "running" && now() === 0) {
      Object.assign(timer, { completed_phase_id: timer.phase_id, completed_phase: timer.phase, completed_at: new Date().toISOString() });
      begin(timer.phase === "focus" ? "short_break" : "focus");
      timer.revision += 1;
    }
    const { remaining, ...rest } = timer;
    return { timer: { ...rest, remaining_seconds: now(), deadline_at: timer.status === "running" ? new Date(Date.now() + now() * 1000).toISOString() : null }, server_now: new Date().toISOString(), settings };
  };
  const does = {
    pause: () => { timer.remaining = now(); timer.status = "paused"; },
    resume: () => { since = Date.now(); timer.status = "running"; },
    stop: () => Object.assign(timer, { status: "idle", phase: "focus", phase_id: null, remaining: settings.focus_seconds }),
    start: () => { timer.status = "running"; begin("focus"); },
  };
  const setup = async (context) => {
    await context.route("**/api/study/timer", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: answer() });
      const { action, revision } = route.request().postDataJSON();
      if (revision !== timer.revision) return route.fulfill({ status: 409, json: { error: "Study state changed in another window. Reload before editing." } });
      asked.push(action);
      does[action]();
      timer.revision += 1;
      return route.fulfill({ json: answer() });
    });
    await context.route("**/api/study/settings", (route) => { Object.assign(settings, route.request().postDataJSON(), { revision: settings.revision + 1 }); return route.fulfill({ json: { settings } }); });
  };
  /** As if time had gone by. */
  const jump = (to) => { timer.remaining = to; since = Date.now(); timer.revision += 1; };
  return { setup, asked, timer, settings, jump };
}
