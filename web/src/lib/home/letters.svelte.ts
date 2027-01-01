import { api } from "../api";
import type { RikaDraft } from "../rika/rika";
import { rika } from "../rika/session.svelte";

/** So long after the last key what he wrote is kept, in ms. */
const KEEPS = 500;
/** So long keys rest when the page came by itself, in ms: one that was meant for Home sends nothing. */
const CAME = 1000;

/** To whom a letter goes, as he knows them. */
export const nameOf = ({ original, to }: RikaDraft) => original?.sender || to.split("@")[0];
const names = (letters: readonly RikaDraft[]) => new Intl.ListFormat("en").format(letters.map(nameOf));

/**
 * The letters Rika wrote, from "3 letters to send" until they are sent: the page that shows them (home/LettersPage.svelte),
 * what he changes there, and those that are out and can still be pulled back. It outlives a visit to another page.
 */
class Letters {
  open = $state(false);
  /** Where he came from, when it was not Home. */
  #from: string | null = null;
  /** That one alone. */
  only = $state<string | null>(null);
  #later = $state.raw<readonly string[]>([]);
  /** What he wrote, until the page is closed. */
  #texts = $state.raw<Record<string, string>>({});
  /** Those that were pushed out together. */
  round = $state.raw<readonly string[] | null>(null);
  /** They are on their way to being held. */
  busy = $state(false);
  error = $state("");
  /** For those who hear the page. */
  said = $state("");
  #came = 0;
  #back: (() => unknown)[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  #saving: Promise<boolean> = Promise.resolve(true);

  readonly #all = $derived(rika.entries.filter((entry): entry is RikaDraft => entry.kind === "mail").reverse());
  /** Written and not sent, the newest first. */
  readonly waiting = $derived(this.#all.filter((one) => ["draft", "cancelled", "failed"].includes(one.status)));
  /** Sent by him, and still here for a moment. */
  readonly held = $derived(this.#all.filter((one) => one.status === "scheduled" && !one.auto));
  /** They are out, and their last line still stands at the top. */
  readonly out = $derived(!this.open && (this.busy || this.held.length > 0));
  readonly shown = $derived.by(() => {
    // On their way out or back they stay what they were, whatever each of them is by then.
    if (!this.open || (this.busy && this.round)) { const ids = this.round ?? this.held.map((one) => one.id); return this.#all.filter((one) => ids.includes(one.id)); }
    return this.waiting.filter((one) => (this.only ? one.id === this.only : !this.#later.includes(one.id)));
  });

  text = (letter: RikaDraft) => this.#texts[letter.id] ?? letter.body;

  /** Opens the page; from elsewhere it goes to Home first, and Escape back. */
  show() {
    this.only = null;
    this.#later = [];
    this.#back = [];
    this.error = "";
    if (!["", "#", "#today"].includes(location.hash)) { this.#from = location.hash; location.hash = "#today"; }
    this.open = true;
  }
  /** Keys may send: not in the moment after the page came by itself. */
  get awake() { return Date.now() - this.#came > CAME; }
  close() {
    this.open = false;
    this.only = null;
    this.#later = [];
    void this.#keep();
    const from = this.#from;
    this.#from = null;
    if (from) location.hash = from;
  }

  write(letter: RikaDraft, text: string) {
    this.#texts = { ...this.#texts, [letter.id]: text };
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#keep(), KEEPS);
  }
  /** What he writes from here on is taken back in one. */
  begins(letter: RikaDraft) {
    const was = this.text(letter);
    this.#back.push(() => { if (this.text(letter) === was) return this.undo(); this.write(letter, was); });
  }
  /** Keeps all that was changed; false when something could not be. */
  #keep(): Promise<boolean> {
    clearTimeout(this.#timer);
    return (this.#saving = this.#saving.then(async () => {
      let kept = true;
      for (const letter of this.waiting) {
        const body = this.#texts[letter.id];
        if (body === undefined || body === letter.body) continue;
        // An empty one is not a letter yet.
        if (!body.trim()) { kept = false; continue; }
        try {
          const { draft } = await api<{ draft: RikaDraft }>(`/rika/mail/drafts/${letter.id}`, { body });
          rika.apply({ type: "mail", mail: draft });
          this.error = "";
        } catch (cause) { this.error = (cause as Error).message; kept = false; }
      }
      return kept;
    }));
  }

  alone(letter: RikaDraft) {
    const was = this.only;
    this.only = letter.id;
    this.#back.push(() => { this.only = was; });
  }
  later(letter: RikaDraft) {
    const was = this.#later, only = this.only;
    this.#later = [...was, letter.id];
    this.only = null;
    this.#back.push(() => { this.#later = was; this.only = only; });
  }
  async remove(letter: RikaDraft) {
    if (!(await rika.mailAction(letter.id, "discard"))) { this.error = rika.error; return; }
    this.only = null;
    this.#back.push(() => rika.mailAction(letter.id, "undo"));
  }
  /** Takes the last thing done on the page back; false when there is none. */
  undo(): boolean {
    const back = this.#back.pop();
    if (back) void back();
    else if (this.held.length) void this.pull();
    else return false;
    return true;
  }

  /** What he sees goes out; false, and it stands here as before, when one of them could not. */
  async send(): Promise<boolean> {
    const letters = this.shown;
    if (this.busy || !this.open || !letters.length) return false;
    this.busy = true;
    this.error = "";
    this.round = letters.map((one) => one.id);
    this.open = false;
    this.#from = null;
    const back = async (error: string) => {
      for (const { id } of this.held) if (this.round?.includes(id)) await rika.mailAction(id, "undo");
      this.round = null;
      this.#came = Date.now();
      this.open = true;
      this.error = error;
      this.busy = false;
      return false;
    };
    if (!(await this.#keep())) return back(this.error || "An empty letter can’t be sent.");
    for (const { id } of letters) if (!(await rika.mailAction(id, "send"))) return back(rika.error);
    this.#back = [];
    this.said = `On the way to ${names(letters)}. Control Z takes ${letters.length === 1 ? "it" : "them"} back.`;
    this.busy = false;
    return true;
  }
  /** Those that are out come back, as they were. */
  async pull() {
    if (this.busy) return;
    const held = this.held;
    this.busy = true;
    this.round ??= held.map((one) => one.id);
    this.error = "";
    this.open = true;
    for (const { id } of held) if (!(await rika.mailAction(id, "undo"))) this.error = rika.error;
    this.round = null;
    this.busy = false;
    this.said = "Taken back.";
  }
  /** Once all that were out are decided: gone, or back by itself with the reason. `free`: nobody is in the middle of something. */
  settle(free: boolean) {
    if (!this.round || this.busy || this.held.length) return;
    const all = this.#all.filter((one) => this.round!.includes(one.id)), failed = all.filter((one) => one.status === "failed"), sent = all.filter((one) => one.status === "sent");
    if (failed.length && !free && !this.open) return;
    if (sent.length) this.said = `Sent to ${names(sent)}.`;
    this.round = null;
    if (!failed.length || this.open) return;
    this.said += ` Not sent to ${names(failed)}.`;
    this.show();
    this.#came = Date.now();
  }
}
export const letters = new Letters();
