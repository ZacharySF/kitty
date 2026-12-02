/**
 * What the Focus looks draw from Study's Pomodoro timer, as plain functions so they can be
 * tested without a browser. A session is a 5-minute priming phase, then focus and short
 * breaks in turn for as long as it runs; `cycle` counts the focus phases it has completed.
 */
export type Phase = "priming" | "focus" | "short_break";
export const PRIMING_SECONDS = 300;
/** The focus lengths the pills offer, in minutes; the settings allow 1 to 240. */
export const PRESETS = [25, 50, 15];

/**
 * The pills: the usual lengths, the configured one pressed. A length set elsewhere that is
 * none of them takes the last pill, so the current setting is always on screen.
 */
export function presets(focusSeconds: number | undefined): { minutes: number; on: boolean }[] {
  const current = focusSeconds ? Math.round(focusSeconds / 60) : 0;
  const list = PRESETS.includes(current) || !current ? PRESETS : [...PRESETS.slice(0, -1), current];
  return list.map((minutes) => ({ minutes, on: minutes === current }));
}

/** "25:00" for 1500 seconds. */
export function clockOf(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60).toString().padStart(2, "0")}:${(whole % 60).toString().padStart(2, "0")}`;
}

/** "25 min" for 1500 seconds. */
export const minutesOf = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`;

/** A phase's place in the session: priming 0, then focus 1, break 2, focus 3, … (`cycle` focus phases done). */
export function stepOf(phase: Phase, cycle: number): number {
  return phase === "priming" ? 0 : phase === "focus" ? 1 + 2 * cycle : 2 * cycle;
}
export const phaseAt = (step: number): Phase => (step === 0 ? "priming" : step % 2 ? "focus" : "short_break");
export const phaseLabel = (phase: Phase) => (phase === "priming" ? "Priming" : phase === "focus" ? "Focus" : "Break");

export type Step = { step: number; phase: Phase; seconds: number; fill: number };
/**
 * `count` steps of the session around the one running (`now`, filled `done` of the way):
 * at most `before` finished ones ahead of it, the rest still to come. Before a session the
 * window starts at its priming phase with nothing filled.
 */
export function stepsAround(now: number, done: number, count: number, before: number, lengths: { focus: number; rest: number }): Step[] {
  const first = Math.max(0, now - before);
  return Array.from({ length: count }, (_, at) => {
    const step = first + at;
    const phase = phaseAt(step);
    const seconds = phase === "priming" ? PRIMING_SECONDS : phase === "focus" ? lengths.focus : lengths.rest;
    return { step, phase, seconds, fill: step < now ? 1 : step === now ? done : 0 };
  });
}
