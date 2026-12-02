import { api } from "../../../api";
import { studyTimer } from "../../../studyTimer.svelte";
import { clockOf, phaseLabel, PRIMING_SECONDS, stepOf, type Phase } from "./focus";

/** The timer settings `/study/timer` answers with: the whole settings row. */
type Settings = { revision?: number; focus_seconds?: number; short_break_seconds?: number };

/**
 * The Focus looks' view of Study's timer (studyTimer.svelte.ts, the one the top bar and
 * the classic Focus widget share, so starting it here starts it everywhere), plus the one
 * thing only the pill look does: set the focus length, as Study's timer settings do.
 */
class FocusTimer {
  timer = $derived(studyTimer.result?.timer);
  settings = $derived((studyTimer.result?.settings ?? {}) as Settings);
  idle = $derived(!this.timer || this.timer.status === "idle");
  paused = $derived(this.timer?.status === "paused");
  phase = $derived<Phase>(this.idle ? "priming" : (this.timer?.phase ?? "priming"));
  /** How long the focus phase runs, in seconds; 0 until the server says. */
  focusSeconds = $derived(this.settings.focus_seconds ?? 0);
  restSeconds = $derived(this.settings.short_break_seconds ?? 0);
  /** Before a session: the focus length, as the clock will show it. */
  length = $derived(this.focusSeconds ? clockOf(this.focusSeconds) : "");
  /** What the big figure shows: the time left, or the focus length before a session. */
  clock = $derived(this.idle ? this.length : studyTimer.clock);
  /** The running phase's share already run, 0–1 (0 before a session). */
  done = $derived(this.idle || !this.timer?.duration_seconds ? 0 : Math.min(1, Math.max(0, 1 - studyTimer.remaining / this.timer.duration_seconds)));
  /** Focus phases this session has completed. */
  rounds = $derived(this.idle ? 0 : (this.timer?.cycle ?? 0));
  /** The running phase's place in the session (focus.ts `stepOf`). */
  step = $derived(this.idle ? 0 : stepOf(this.phase, this.rounds));
  /** "Focus", "Priming", "Break" or "Paused": what is happening, for labels. */
  status = $derived(this.paused ? "Paused" : phaseLabel(this.phase));
  saving = $state(false);
  /** Why setting the length failed; cleared by the next try. */
  failed = $state("");
  blocked = $derived(!this.timer || studyTimer.busy || studyTimer.offline || this.saving);
  /** What to say went wrong: a failed length, or the timer never answering (as the classic widget says it). */
  error = $derived(this.failed || (studyTimer.result ? "" : studyTimer.error));
  /** The spoken timer, as the classic widget's `role="timer"` names it. */
  spoken = $derived(`${studyTimer.phase}, ${studyTimer.clock} left`);

  lengthOf(phase: Phase) {
    return phase === "priming" ? PRIMING_SECONDS : phase === "focus" ? this.focusSeconds : this.restSeconds;
  }

  act(action: "start" | "pause" | "resume" | "stop") {
    return studyTimer.act(action);
  }

  /** Sets the focus length to `minutes`, from the next focus phase on, as Study's settings stepper does. */
  async setLength(minutes: number) {
    const revision = this.settings.revision;
    if (this.blocked || revision === undefined || minutes * 60 === this.focusSeconds) return;
    this.saving = true;
    this.failed = "";
    try {
      await api("/study/settings", { revision, focus_seconds: minutes * 60 });
      window.dispatchEvent(new CustomEvent("kitty-study-changed"));
    } catch (cause) {
      this.failed = (cause as Error).message;
    } finally {
      await studyTimer.load();
      this.saving = false;
    }
  }
}

export const focusTimer = new FocusTimer();
