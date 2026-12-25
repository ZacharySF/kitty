import { studyTimer, type TimerResult } from "./studyTimer.svelte";
import { sendSystem } from "./systemNotify";

const SOUND_KEY = "kitty-study-last-sound";
const NOTICE_KEY = "kitty-study-last-notification";
const claimed = (key: string, phase: string) => { try { return localStorage.getItem(key) === phase; } catch { return false; } };
/** The in-memory phase still keeps this window from repeating itself where storage is off. */
const claim = (key: string, phase: string) => { try { localStorage.setItem(key, phase); } catch { /* Optional storage. */ } };

/**
 * What happens when a study phase ends: a line under the sidebar's timer, a beep and a system
 * notification, once across every open window. Browsers only play sound after a gesture, so any
 * press readies it; when it still can't play, `silent` says so and `ready` retries.
 */
class TimerAlerts {
  message = $state("");
  silent = $state(false);
  #audio: AudioContext | null = null;
  #phase = "";

  start(): () => void {
    const ready = () => this.ready();
    const events = ["pointerdown", "keydown"] as const;
    for (const name of events) document.addEventListener(name, ready);
    window.addEventListener("kitty-study-unlock-sound", ready);
    return () => {
      for (const name of events) document.removeEventListener(name, ready);
      window.removeEventListener("kitty-study-unlock-sound", ready);
      void this.#audio?.close();
      this.#audio = null;
    };
  }

  ready(): void {
    if (studyTimer.result?.settings?.sound === false || this.#audio?.state === "running" || !("AudioContext" in window)) return;
    this.#audio ??= new AudioContext();
    this.#audio.resume().then(() => { if (this.#audio?.state === "running") this.silent = false; }, () => { /* Stays silent until the next press. */ });
  }
  #beep(): boolean {
    const audio = this.#audio;
    if (audio?.state !== "running") return false;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.connect(gain).connect(audio.destination);
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(0.12, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.6);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.65);
    return true;
  }

  /** Tells of the phase `result` says just ended, unless this window already did. */
  async announce({ timer, settings }: TimerResult): Promise<void> {
    const phase = timer.completed_phase_id;
    if (!phase || phase === this.#phase) return;
    this.#phase = phase;
    this.message = timer.completed_phase === "focus" ? "Focus saved. Take your break."
      : "Break over. Back to focus.";
    const tell = () => {
      if (settings?.sound && !claimed(SOUND_KEY, phase)) {
        if (this.#beep()) claim(SOUND_KEY, phase);
        else this.silent = true;
      }
      if (settings?.notifications && !claimed(NOTICE_KEY, phase)) {
        claim(NOTICE_KEY, phase);
        void sendSystem({ key: "kitty-study-phase", title: "Study", body: this.message, actions: false });
      }
    };
    // The shared lock makes check, play and claim one step across windows.
    if (navigator.locks) await navigator.locks.request("kitty-study-phase-alert", tell);
    else tell();
  }
}

export const timerAlerts = new TimerAlerts();
