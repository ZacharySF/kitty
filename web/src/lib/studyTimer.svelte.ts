import { api } from "./api";

export type TimerSettings = { revision: number; timezone: string; focus_seconds: number; short_break_seconds: number; sound: boolean; notifications: boolean };
export type Timer = {
  revision: number;
  status: "idle" | "running" | "paused";
  phase: "focus" | "short_break";
  phase_id: string | null;
  session_id: string | null;
  completed_at: string | null;
  completed_phase_id: string | null;
  completed_phase: "focus" | "short_break" | null;
  deadline_at: string | null;
  remaining_seconds: number;
  duration_seconds?: number;
  cycle?: number;
  notes?: string;
};
export type TimerResult = {
  timer: Timer;
  server_now: string;
  settings?: TimerSettings;
};

/** This device's time zone: whose midnight a study day ends at. */
export const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const CACHE = "kitty-study-focus-bar";

/**
 * The study (Pomodoro) timer as the server keeps it, read once for everything that shows
 * it: the sidebar's next step and Home (home/Focus.svelte) share this state, one 2 s poll and one 250 ms
 * clock, running only while something uses it (`use`).
 */
class StudyTimer {
  result = $state<TimerResult | null>(null);
  /** Counts answers from the server, so a watcher can tell a fresh one from the cache. */
  loads = $state(0);
  now = $state(Date.now());
  offset = $state(0);
  busy = $state(false);
  offline = $state(false);
  /** Why the last press did nothing; the next press or answer from the server clears it. */
  error = $state("");
  #loading: Promise<void> | null = null;
  #zone: Promise<void> | null = null;
  #users = 0;
  #release: (() => void) | null = null;

  remaining = $derived.by(() => {
    const timer = this.result?.timer;
    return timer?.status === "running" && timer.deadline_at
      ? Math.max(0, Math.ceil((Date.parse(timer.deadline_at) - this.now - this.offset) / 1000))
      : Math.ceil(timer?.remaining_seconds || 0);
  });
  clock = $derived(`${Math.floor(this.remaining / 60).toString().padStart(2, "0")}:${(this.remaining % 60).toString().padStart(2, "0")}`);
  phase = $derived(this.result?.timer.phase === "short_break" ? "Break" : "Focus");

  /** Saves this device's zone for study when another is set. Asked for by whatever shows study first, tried once a page load. */
  followZone(): Promise<void> {
    return this.#zone ??= (async () => {
      try {
        const { settings } = await api<TimerResult>("/study/timer");
        if (settings && settings.timezone !== deviceZone) await api("/study/settings", { ...settings, timezone: deviceZone });
      } catch { /* What reads or starts study names the zone itself; the next page load tries again. */ }
    })();
  }

  /** `fresh`: after a change, when an answer on its way may still be from before it. */
  async load(fresh = false): Promise<void> {
    if (fresh) await this.#loading;
    return (this.#loading ??= this.#ask());
  }
  async #ask() {
    try {
      const result = await api<TimerResult>("/study/timer");
      this.result = result;
      this.now = Date.now();
      this.offset = Date.parse(result.server_now) - this.now;
      this.offline = false;
      this.error = "";
      this.loads += 1;
      try { localStorage.setItem(CACHE, JSON.stringify(result)); } catch { /* Server remains authoritative. */ }
    } catch {
      this.offline = true;
    } finally {
      this.#loading = null;
    }
  }

  /** `about` is what a focus that starts is on: its class and a few words. */
  async act(action: string, about: { subject_id?: number | null; notes?: string } = {}) {
    if (!this.result || this.busy) return;
    // The click is the gesture that lets the top bar's sound play.
    window.dispatchEvent(new CustomEvent("kitty-study-unlock-sound"));
    this.busy = true;
    this.error = "";
    try {
      // Saving the zone moves an idle timer's revision, so a start asks for the one that stands after it.
      if (action === "start") await this.followZone();
      const { timer } = action === "start" ? await api<TimerResult>("/study/timer") : this.result;
      await api("/study/timer", { action, revision: timer.revision, request_id: crypto.randomUUID(), ...(action === "start" ? { timezone: deviceZone, subject_id: null, ...about } : {}) });
      await this.load(true);
      window.dispatchEvent(new CustomEvent("kitty-study-changed"));
    } catch (cause) {
      await this.load(true);
      this.error = (cause as Error).message;
    } finally {
      this.busy = false;
    }
  }

  /** Saves part of the settings; false when they stay as they were, with why in `error`. */
  async save(part: Partial<TimerSettings>): Promise<boolean> {
    this.busy = true;
    this.error = "";
    try {
      // Read again first: another window, or the device's zone, may have saved since.
      const { settings } = await api<TimerResult>("/study/timer");
      await api("/study/settings", { ...settings, ...part });
      await this.load(true);
      return true;
    } catch (cause) {
      await this.load(true);
      this.error = (cause as Error).message;
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Keeps the timer fresh while the caller is on screen; returns the release. */
  use(): () => void {
    if (!this.#users++) this.#release = this.#begin();
    return () => {
      if (--this.#users) return;
      this.#release?.();
      this.#release = null;
    };
  }

  #begin() {
    try {
      const cached = localStorage.getItem(CACHE);
      if (cached && !this.result) {
        this.result = JSON.parse(cached);
        this.offline = true;
      }
    } catch { /* Ignore a malformed cache. */ }
    void this.load();
    void this.followZone();
    // The clock only moves while a phase runs; an idle timer is asked for far less often
    // (starting it anywhere raises `kitty-study-changed`, and focus refreshes it too).
    const tick = window.setInterval(() => {
      if (this.result?.timer.status !== "running") return;
      this.now = Date.now();
      if (this.remaining === 0) void this.load();
    }, 250);
    let quiet = 0;
    const refresh = window.setInterval(() => {
      if (this.busy || document.hidden) return;
      const idle = this.result?.timer.status === "idle";
      quiet = idle ? quiet + 1 : 0;
      if (!idle || quiet % 10 === 0) void this.load();
    }, 2000);
    const wake = () => { if (document.visibilityState === "visible") void this.load(); };
    const changed = () => void this.load();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", changed);
    window.addEventListener("online", changed);
    window.addEventListener("kitty-study-changed", changed);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(refresh);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", changed);
      window.removeEventListener("online", changed);
      window.removeEventListener("kitty-study-changed", changed);
    };
  }
}

export const studyTimer = new StudyTimer();
