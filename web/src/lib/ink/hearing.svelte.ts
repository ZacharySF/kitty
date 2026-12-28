/**
 * What is said while a page is written: the microphone Rika listens with (rika/mic.ts), packed with the engine's own Opus
 * encoder and written to this computer's disk every few seconds, so a crash or an empty battery costs no more than those. It
 * belongs to the page it was begun on and to no part of the window: it runs until it is stopped, whatever is on screen.
 */
import { mount, unmount } from "svelte";
import { ApiError, api } from "../api";
import { activeModules } from "../modules.svelte";
import { Mic, MicError, VOICE_RATE } from "../rika/mic";
import HearingMark from "./HearingMark.svelte";
import { Ogg } from "./ogg";
import { Silence } from "./sound";

/** How long a bar is and how often the disk gets what came, in ms (server/src/notes/sounds.rs has the same bar). */
const BAR = 250, EVERY = 4000;
/** About 10 MB an hour: speech is clear at this, in bits a second. */
const BITS = 24_000;
/** The computer slept this long, in ms: what comes after is another sound. */
const SLEPT = 10_000;
/** How many bars the foot shows. */
export const BARS = 120;
type Part = { data: Uint8Array; bars: number[] };

/** One file of sound on its way to the disk. */
class Taking {
  readonly page: number;
  readonly started: number;
  readonly clock = new Silence(VOICE_RATE, SLEPT);
  #encoder: AudioEncoder;
  #ogg = new Ogg(Math.random() * 2 ** 32);
  #packets: Uint8Array[] = [];
  #skip = 0;
  #begun = false;
  #samples = 0;
  #peak = 0; #heard = 0;
  #bars: number[] = [];
  #waiting: Part[] = [];
  #offset = 0; #at = 0;
  #sending: Promise<void> | null = null;
  #bar: (loud: number) => void; #failed: (message: string) => void;
  constructor(page: number, started: number, bar: (loud: number) => void, failed: (message: string) => void) {
    this.page = page;
    this.started = started;
    this.#bar = bar;
    this.#failed = failed;
    this.#encoder = new AudioEncoder({
      output: (chunk, about) => {
        // The first says how many samples are there only for the decoder to settle.
        const id = about?.decoderConfig?.description;
        if (id) { const view = ArrayBuffer.isView(id) ? new DataView(id.buffer, id.byteOffset, id.byteLength) : new DataView(id); if (view.byteLength >= 12) this.#skip = view.getUint16(10, true); }
        const packet = new Uint8Array(chunk.byteLength);
        chunk.copyTo(packet);
        this.#packets.push(packet);
      },
      error: () => failed("The sound could not be packed; the recording has stopped"),
    });
    this.#encoder.configure({ codec: "opus", sampleRate: VOICE_RATE, numberOfChannels: 1, bitrate: BITS });
  }
  hear(pcm: Int16Array<ArrayBuffer>) {
    if (this.#encoder.state !== "configured") return;
    this.#encoder.encode(new AudioData({ format: "s16", sampleRate: VOICE_RATE, numberOfChannels: 1, numberOfFrames: pcm.length, timestamp: (this.#samples / VOICE_RATE) * 1e6, data: pcm }));
    this.#samples += pcm.length;
    for (const value of pcm) {
      this.#peak = Math.max(this.#peak, Math.abs(value));
      if (++this.#heard < (VOICE_RATE * BAR) / 1000) continue;
      const loud = Math.min(255, Math.round((this.#peak / 32768) * 1.6 * 255));
      this.#bars.push(loud);
      this.#bar(loud / 255);
      this.#heard = this.#peak = 0;
    }
  }
  /** Hands over what came since the last time. */
  write(keepalive = false): Promise<void> {
    if (this.#packets.length) {
      const body = this.#ogg.body(this.#packets), head = this.#begun ? null : new Ogg(0);
      this.#packets = [];
      this.#waiting.push({ data: head ? this.#first(body) : body, bars: this.#bars });
      this.#bars = [];
      this.#begun = true;
    }
    return (this.#sending ??= this.#send(keepalive).finally(() => { this.#sending = null; }));
  }
  #first(body: Uint8Array): Uint8Array { const head = this.#ogg.head(this.#skip), all = new Uint8Array(head.length + body.length); all.set(head); all.set(body, head.length); return all; }
  async #send(keepalive: boolean) {
    for (let failures = 0; this.#waiting.length;) {
      const { data, bars } = this.#waiting[0];
      try {
        await api(`/notes/pages/${this.page}/sound`, { started: this.started, offset: this.#offset, data: base64(data), at: this.#at, bars }, { keepalive });
        this.#offset += data.length;
        this.#at += bars.length;
        this.#waiting.shift();
        failures = 0;
      } catch (cause) {
        if (cause instanceof ApiError && [400, 404, 409, 507].includes(cause.status)) { this.#waiting = []; this.#failed(cause.status === 404 ? "The page is gone; the recording has stopped" : cause.message); return; }
        // The server is away for a moment: nothing is lost meanwhile.
        if (++failures > 30) { this.#failed("The sound could not be written; the recording has stopped"); return; }
        await new Promise((again) => setTimeout(again, 2000));
      }
    }
  }
  async end() {
    if (this.#encoder.state === "configured") await this.#encoder.flush().catch(() => {});
    if (this.#encoder.state !== "closed") this.#encoder.close();
    await this.#sending;
    await this.write();
  }
}
function base64(data: Uint8Array): string {
  let text = "";
  for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(text);
}

class Hearing {
  /** The page it is recorded on, while it runs. */
  page = $state<number | null>(null);
  /** The microphone is being opened. */
  starting = $state(false);
  began = $state(0);
  /** The last of it as the foot shows it: once the line is full, two bars become one. */
  bars = $state.raw<readonly number[]>([]);
  /** Why it did not start, or stopped by itself. */
  problem = $state("");
  /** Whether its dot is on screen; where it is not, a mark of its own says that it runs. */
  seen = $state(false);
  /** Counts the recordings that ended, for the pages that show them. */
  ended = $state(0);
  #mic: Mic | null = null;
  #taking: Taking | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;
  #mark: ReturnType<typeof mount> | null = null;
  /** How many quarter seconds a shown bar stands for, and those it has so far. */
  #every = 1; #some: number[] = [];

  async start(page: number) {
    if (this.page !== null || this.starting) return;
    this.problem = "";
    // Settings: without Voice rika! has no microphone.
    if (!activeModules.enabled.includes("voice")) { this.problem = "The microphone is off. Turn on Voice in Settings to record."; return; }
    if (typeof AudioEncoder === "undefined") { this.problem = "This window cannot record sound."; return; }
    this.starting = true;
    const mic = (this.#mic = new Mic());
    try { await mic.start((pcm) => this.#hear(new Int16Array(pcm)), { far: true }); } catch (cause) {
      this.problem = cause instanceof MicError ? cause.message : "The microphone could not be opened";
      mic.stop();
      this.#mic = null;
      return;
    } finally { this.starting = false; }
    this.page = page;
    this.began = Date.now();
    this.bars = [];
    this.#every = 1;
    this.#some = [];
    this.#timer = setInterval(() => void this.#taking?.write(), EVERY);
    window.addEventListener("pagehide", this.#leave);
    this.#mark = mount(HearingMark, { target: document.body });
  }
  #leave = () => void this.#taking?.write(true);
  #take(started: number) { return (this.#taking = new Taking(this.page!, started, (loud) => this.#show(loud), (message) => { this.problem = message; void this.stop(); })); }
  #hear(pcm: Int16Array<ArrayBuffer>) {
    if (this.page === null) return;
    const now = Date.now(), long = (pcm.length / VOICE_RATE) * 1000;
    let taking = this.#taking ?? this.#take(now - Math.round(long));
    const gap = taking.clock.before(now - taking.started, pcm.length);
    if (gap === null) { void taking.end(); taking = this.#take(now - Math.round(long)); taking.clock.before(long, pcm.length); }
    else if (gap) taking.hear(new Int16Array(gap));
    taking.hear(pcm);
  }
  #show(loud: number) {
    this.#some.push(loud);
    if (this.#some.length < this.#every) return;
    let bars = [...this.bars, Math.max(...this.#some)];
    this.#some = [];
    if (bars.length > BARS) { bars = Array.from({ length: Math.ceil(bars.length / 2) }, (_, i) => Math.max(bars[2 * i], bars[2 * i + 1] ?? 0)); this.#every *= 2; }
    this.bars = bars;
  }
  async stop() {
    if (this.page === null) return;
    const taking = this.#taking;
    this.page = null;
    this.#taking = null;
    this.#mic?.stop();
    this.#mic = null;
    clearInterval(this.#timer);
    window.removeEventListener("pagehide", this.#leave);
    if (this.#mark) void unmount(this.#mark);
    this.#mark = null;
    await taking?.end();
    this.ended++;
  }
}
export const hearing = new Hearing();
