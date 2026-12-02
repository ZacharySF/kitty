import { socketProtocols } from "../../../api";
import { activeModules } from "../../../modules.svelte";
import { Mic, MicError } from "../../../rika/mic";
import { rikaSocketUrl, voiceEnabled, type Segment } from "../../../rika/rika";
import { rika } from "../../../rika/session.svelte";
import { dictated, level } from "./notes";

export type DictationPhase = "idle" | "starting" | "loading" | "listening" | "finishing";
type Heard =
  | { type: "voice.state"; session: string; state: string }
  | { type: "voice.partial"; session: string; text: string }
  | ({ type: "voice.segment"; session: string } & Segment)
  | { type: "voice.final"; session: string; text: string }
  | { type: "voice.error"; session: string; message: string };

/** How many recent loudness readings the level bars draw. */
const LEVELS = 24;

/**
 * Speaking a quick note (the `voice` module): the microphone streams to the on-device
 * transcriber over a socket of the dictation's own, as Rika's voice input does, but the
 * words land in the note's field, after anything already typed; nothing is sent to Rika.
 * `onwords` gets the field's text each time more is heard.
 */
export class Dictation {
  phase = $state<DictationPhase>("idle");
  /** Seconds since the transcriber began listening. */
  seconds = $state(0);
  /** The microphone's loudness, most recent last, 0 to 1. */
  levels = $state<number[]>([]);
  error = $state("");
  /** Voice is on and its pack present; otherwise no look shows a mic. */
  readonly available = $derived(voiceEnabled(activeModules));
  readonly active = $derived(this.phase !== "idle");
  private ended: (() => void)[] = [];
  private socket: WebSocket | null = null;
  private mic: Mic | null = null;
  private session = "";
  private prefix = "";
  private segments: Segment[] = [];
  private started = 0;
  private clock = 0;
  private next = 1;

  constructor(private readonly onwords: (text: string) => void) {}

  /** Starts listening; the words continue `prefix`, what the field held. */
  async start(prefix: string) {
    if (this.active || !this.available || rika.listening) return;
    const session = `n${Date.now().toString(36)}${this.next++}`;
    Object.assign(this, { session, prefix, segments: [], error: "", levels: [], seconds: 0, phase: "starting" });
    const pending: ArrayBuffer[] = [];
    let open = false;
    const mic = (this.mic = new Mic());
    let socket: WebSocket;
    try {
      const protocols = await socketProtocols();
      if (this.session !== session) return; // cancelled meanwhile
      socket = this.socket = new WebSocket(rikaSocketUrl(window.location), protocols);
      const opened = new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new MicError("Voice is offline; try again in a moment"));
      });
      void opened.catch(() => {}); // awaited below, once the microphone is open
      socket.onmessage = (event) => {
        try { this.heard(JSON.parse(String(event.data)) as Heard); } catch { /* A malformed frame is skipped. */ }
      };
      // While starting, a failure to open is the start's to report.
      socket.onclose = () => {
        if (this.socket === socket && this.active && this.phase !== "starting") this.fail("Voice stopped; try again");
      };
      await mic.start((pcm) => {
        if (this.session !== session || this.phase === "finishing") return;
        this.levels = [...this.levels.slice(1 - LEVELS), level(pcm)];
        if (open) socket.send(pcm);
        else pending.push(pcm);
      });
      await opened;
    } catch (cause) {
      if (this.session === session) this.fail(cause instanceof MicError ? cause.message : "The microphone could not be opened");
      return;
    }
    if (this.session !== session) return; // cancelled while the microphone or socket opened
    socket.send(JSON.stringify({ type: "voice.start", session, mode: "command" }));
    for (const pcm of pending.splice(0)) socket.send(pcm);
    open = true;
    if (this.phase === "finishing") socket.send(JSON.stringify({ type: "voice.stop" }));
    else this.phase = "loading";
  }

  /** Stops listening; the field gets the last words once they are transcribed. */
  stop() {
    if (!this.active || this.phase === "finishing") return;
    const starting = this.phase === "starting";
    this.phase = "finishing";
    this.mic?.stop();
    this.mic = null;
    if (!starting) this.socket?.send(JSON.stringify({ type: "voice.stop" }));
  }

  /** Stops listening and resolves once the last words are in the field (at once when idle). */
  finish(): Promise<void> {
    if (!this.active) return Promise.resolve();
    // The app's lib is ES2022 (WebKitGTK), so no Promise.withResolvers.
    const done = new Promise<void>((resolve) => this.ended.push(resolve));
    this.stop();
    return done;
  }

  /** Drops what was said; the field goes back to what was typed. */
  cancel() {
    if (!this.active) return;
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "voice.cancel" }));
    this.onwords(this.prefix);
    this.end();
  }

  /** The look is going away. */
  dispose() {
    if (this.active && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "voice.cancel" }));
    this.end();
  }

  private heard(event: Heard) {
    if (event.session !== this.session || !this.active) return;
    switch (event.type) {
      case "voice.state":
        if (event.state === "listening" && this.phase !== "finishing") {
          this.phase = "listening";
          this.started = Date.now();
          window.clearInterval(this.clock);
          this.clock = window.setInterval(() => (this.seconds = (Date.now() - this.started) / 1000), 250);
        }
        break;
      case "voice.partial":
        this.onwords(dictated(this.prefix, this.segments, event.text));
        break;
      case "voice.segment":
        this.segments = [...this.segments, { start: event.start, end: event.end, text: event.text }];
        this.onwords(dictated(this.prefix, this.segments, ""));
        break;
      case "voice.error":
        this.onwords(dictated(this.prefix, this.segments, ""));
        this.fail(event.message);
        break;
      case "voice.final":
        this.onwords(dictated(this.prefix, [{ text: event.text }], ""));
        if (!event.text.trim()) this.error = "Nothing was heard; try again closer to the mic";
        this.end();
        break;
    }
  }

  private fail(message: string) {
    this.end();
    this.error = message;
  }

  private end() {
    const socket = this.socket;
    this.socket = null;
    this.mic?.stop();
    this.mic = null;
    window.clearInterval(this.clock);
    this.session = "";
    this.phase = "idle";
    this.levels = [];
    socket?.close();
    for (const resolve of this.ended.splice(0)) resolve();
  }
}
