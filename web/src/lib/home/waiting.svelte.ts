import { rika } from "../rika/session.svelte";
import type { RikaDraft } from "../rika/rika";
import type { Row } from "../upNext";
import { upNext } from "../upNext.svelte";
import { jobNews } from "./news.svelte";
import { sayable, type Thing } from "./things";

/** As many due things as Home shows. */
const MOST = 3;
/** How long a ticked one is seen so, in ms. */
const SEEN = 650;
type Undo = () => Promise<unknown>;

/** What waits for him on Home, wherever it stands there, and what can be done with it. `tells` is what the mode in use tells. */
export class Waiting {
  readonly #tells: () => { due: boolean; jobs: boolean };
  /** Ticked, and still seen. */
  #ticked = $state.raw<{ row: Row; at: number }[]>([]);
  /** What takes the last tick or letter back. */
  back = $state.raw<Undo | null>(null);
  busy = $state(false);
  /** Letters that were sent from here and held back again: they wait as before. */
  #held = $state.raw<readonly string[]>([]);

  /** All of it was read: nothing is said before what is more urgent could be known. */
  readonly ready = $derived((upNext.loaded || !!upNext.error) && jobNews.loaded && rika.loaded);

  /** The next things due, the late one first; one that was ticked keeps its place while it is seen. */
  readonly due = $derived.by(() => {
    if (!this.#tells().due) return [];
    const left = upNext.due.filter((row) => !this.#ticked.some((one) => one.row.key === row.key)).slice(0, MOST - this.#ticked.length).map((row) => ({ row, done: false }));
    for (const { row, at } of this.#ticked) left.splice(Math.min(at, left.length), 0, { row, done: true });
    return left;
  });
  /** Letters Rika wrote that wait to be sent. */
  readonly letters = $derived(rika.entries.filter((entry): entry is RikaDraft => entry.kind === "mail" && (entry.status === "draft" || (entry.status === "cancelled" && this.#held.includes(entry.id)))));
  /** What else Rika asks; whether something due is done she asks in the conversation, here it stands with its box. */
  readonly asks = $derived([
    ...rika.pending.map((one) => ({ key: `approval ${one.id}`, name: one.summary })),
    ...rika.pendingPlans.filter((one) => one.plan_kind !== "checkin").map((one) => ({ key: `plan ${one.id}`, name: one.items.find((item) => item.question)?.question?.text ?? "Your brain dump" })),
  ]);
  readonly news = $derived.by(() => jobNews.lines(this.#tells().jobs));
  /** All of it, in the order the line says it. */
  readonly things = $derived<Thing[]>(sayable({ due: this.due.map((one) => one.row), asks: this.asks, letters: this.letters.length, news: this.news, now: upNext.now }));

  constructor(tells: () => { due: boolean; jobs: boolean }) { this.#tells = tells; }

  #return(key: string) { this.#ticked = this.#ticked.filter((one) => one.row.key !== key); }
  async tick(key: string) {
    const at = this.due.findIndex((one) => one.row.key === key), row = this.due[at]?.row;
    if (!row || this.due[at].done) return;
    this.#ticked = [...this.#ticked, { row, at }];
    const seen = new Promise((done) => setTimeout(done, SEEN)), undo = await upNext.finish(row);
    if (undo) {
      this.back = () => { this.#return(key); return undo(); };
      await seen;
    }
    this.#return(key);
  }
  /** They wait a moment before they go: until then they can be held back. */
  async send(letters: readonly RikaDraft[]) {
    if (this.busy) return;
    this.busy = true;
    const sent: string[] = [];
    for (const { id } of letters) if (await rika.mailAction(id, "send")) sent.push(id);
    this.busy = false;
    if (sent.length) this.back = async () => {
      this.#held = [...this.#held, ...sent];
      for (const id of sent) await rika.mailAction(id, "undo");
    };
  }
}
