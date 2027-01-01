import { api } from "../api";
import { activeModules } from "../modules.svelte";
import { studyTimer } from "../studyTimer.svelte";
import type { Meaning } from "./meaning";

/** So long something done to the timer on Home can be taken back, in ms. */
const BACK = 4000;

/** What Home does with the study timer: it begins a focus from its line, ends one, and takes either back. */
class HomeFocus {
  /** Ended here: until it cannot be taken back any more the timer only stands still. */
  #ended = $state.raw<{ phase: string; ran: boolean } | null>(null);
  /** The way back, and the words that return with it. */
  #way = $state.raw<{ words: string; go: () => Promise<unknown> } | null>(null);
  #over: ReturnType<typeof setTimeout> | undefined;
  /** One change of the timer after the other. */
  #last: Promise<unknown> = Promise.resolve();

  readonly #on = $derived(activeModules.enabled.includes("workspace"));
  readonly #timer = $derived(studyTimer.result?.timer);
  /** A focus or the break after it has Home. What was remembered from the last visit counts until the server has answered, unless its time is over. */
  readonly shown = $derived(this.#on && !!this.#timer && this.#timer.status !== "idle" && this.#timer.phase_id !== this.#ended?.phase && (studyTimer.loads > 0 || studyTimer.remaining > 0));
  /** The minutes a focus begun in the line has; null while one runs. */
  readonly minutes = $derived(this.#on && !(this.shown && this.#timer?.phase === "focus") ? Math.round((studyTimer.result?.settings?.focus_seconds ?? 1500) / 60) : null);
  /** What was done last can still be taken back. */
  readonly held = $derived(!!this.#way);

  #act(action: string, about?: { subject_id: number | null; notes?: string }) {
    return (this.#last = this.#last.then(() => studyTimer.act(action, about)));
  }
  #offer(words: string, go: () => Promise<unknown>, over?: () => void) {
    this.#way = { words, go };
    this.#over = setTimeout(() => { this.#forget(); over?.(); }, BACK);
  }
  #forget() {
    clearTimeout(this.#over);
    window.removeEventListener("pagehide", this.#leave);
    this.#way = null;
  }

  /** Begins what `words` mean, or a thing of his list, which `notes` names; the length that was typed is the setting from now on. False when it did not begin: the timer's toast says why. */
  async begin({ minutes, typed, subject }: Omit<Extract<Meaning, { does: "focus" }>, "does">, words: string, notes = ""): Promise<boolean> {
    this.#forget();
    await this.#last;
    const before = studyTimer.result?.settings?.focus_seconds, length = minutes * 60, other = typed && length !== before;
    if (this.#timer && this.#timer.status !== "idle") await this.#act("stop");
    this.#ended = null;
    if (other && !(await studyTimer.save({ focus_seconds: length }))) return false;
    await this.#act("start", { subject_id: subject, notes });
    if (this.#timer?.status !== "running") return false;
    this.#offer(words, async () => {
      await this.#act("stop");
      if (other && before) await studyTimer.save({ focus_seconds: before });
    });
    return true;
  }
  /** Stands still, or goes on. */
  async pause() {
    await this.#last;
    await this.#act(this.#timer?.status === "running" ? "pause" : "resume");
  }
  /** Ends it, without a question. */
  async end() {
    this.#forget();
    await this.#last;
    const timer = this.#timer;
    if (!timer?.phase_id || timer.status === "idle") return;
    const ran = timer.status === "running";
    this.#ended = { phase: timer.phase_id, ran };
    window.addEventListener("pagehide", this.#leave);
    this.#offer("", async () => {
      this.#ended = null;
      if (ran) await this.#act("resume");
    }, () => void this.#stop());
    if (ran) await this.#act("pause");
  }
  /** Takes the last of these back; returns its words, or null when there is nothing to take back. */
  async back(): Promise<string | null> {
    const way = this.#way;
    this.#forget();
    await way?.go();
    return way?.words ?? null;
  }

  async #stop() {
    await this.#last;
    // Another window may have let it go on.
    if (this.#holds()) await this.#act("stop");
    this.#ended = null;
  }
  #holds = () => this.#timer?.phase_id === this.#ended?.phase && this.#timer?.status === "paused";
  /** The window closes within these seconds: the end stands. */
  #leave = () => {
    if (this.#holds()) void api("/study/timer", { action: "stop", revision: this.#timer!.revision, request_id: crypto.randomUUID() }, { keepalive: true });
  };
}

export const homeFocus = new HomeFocus();
