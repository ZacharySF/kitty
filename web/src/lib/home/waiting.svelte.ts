import { rika } from "../rika/session.svelte";
import type { RikaDraft } from "../rika/rika";
import type { Row } from "../upNext";
import { upNext, type Undo } from "../upNext.svelte";
import { jobNews } from "./news.svelte";
import { daysOf } from "./things";

/** How long a ticked one is seen so, in ms. */
const SEEN = 650;
/** One thing in a list; `id` stays the same from the moment it was typed. One without `row.task`, `row.reminder` or `row.once` is on its way to the calendar. */
export type Listed = { id: string; row: Row; done: boolean };

/** What waits for him on Home, wherever it stands there, and what can be done with it. `tells` is what the mode in use tells. */
export class Waiting {
  readonly #tells: () => { due: boolean; jobs: boolean };
  /** Ticked, and still seen. */
  #ticked = $state.raw<{ row: Row; at: number; later: boolean }[]>([]);
  /** Typed here and on their way. */
  #coming = $state.raw<Row[]>([]);
  /** What was typed here, by its key in the calendar: under which key it was typed. It stands last, where it was typed. */
  #typed = $state.raw<Record<string, string>>({});
  #count = 0;
  /** What takes the last change or letter back. */
  back = $state.raw<Undo | null>(null);
  busy = $state(false);
  /** Letters that were sent from here and held back again: they wait as before. */
  #held = $state.raw<readonly string[]>([]);

  /** All of it was read: nothing is said before what is more urgent could be known. */
  readonly ready = $derived((upNext.loaded || !!upNext.error) && jobNews.loaded && rika.loaded);

  readonly #days = $derived.by(() => (this.#tells().due ? daysOf(upNext.rows, upNext.now) : { today: [], later: [] }));
  /** What there is to do today; one that was ticked keeps its place while it is seen. */
  readonly today = $derived.by(() => {
    const typed = (row: Row) => !!this.#typed[row.key], order = (row: Row) => Number(this.#typed[row.key].slice(6)), rows = this.#days.today;
    const all = this.#listed([...rows.filter((row) => !typed(row)), ...rows.filter(typed).sort((a, b) => order(a) - order(b))], false), here = new Set(all.map((one) => one.id));
    return [...all, ...(this.#tells().due ? this.#coming : []).filter((row) => !here.has(row.key)).map((row) => ({ id: row.key, row, done: false }))];
  });
  /** What can be done after today. */
  readonly later = $derived(this.#listed(this.#days.later, true));
  /** Letters Rika wrote that wait to be sent. */
  readonly letters = $derived(rika.entries.filter((entry): entry is RikaDraft => entry.kind === "mail" && (entry.status === "draft" || (entry.status === "cancelled" && this.#held.includes(entry.id)))));
  /** What else Rika asks; whether something due is done she asks in the conversation, here it stands with its box. */
  readonly asks = $derived([
    ...rika.pending.map((one) => ({ key: `approval ${one.id}`, name: one.summary })),
    ...rika.pendingPlans.filter((one) => one.plan_kind !== "checkin").map((one) => ({ key: `plan ${one.id}`, name: one.items.find((item) => item.question)?.question?.text ?? "Your brain dump" })),
  ]);
  readonly news = $derived.by(() => jobNews.lines(this.#tells().jobs));

  constructor(tells: () => { due: boolean; jobs: boolean }) { this.#tells = tells; }

  #listed(rows: readonly Row[], later: boolean): Listed[] {
    const gone = this.#ticked.filter((one) => one.later === later), id = (row: Row) => this.#typed[row.key] ?? row.key;
    const left = rows.filter((row) => !this.#ticked.some((one) => one.row.key === row.key)).map((row): Listed => ({ id: id(row), row, done: false }));
    for (const { row, at } of gone) left.splice(Math.min(at, left.length), 0, { id: id(row), row, done: true });
    return left;
  }
  #return(key: string) { this.#ticked = this.#ticked.filter((one) => one.row.key !== key); }
  async tick(row: Row) {
    const later = this.later.some((one) => one.row.key === row.key), at = (later ? this.later : this.today).findIndex((one) => one.row.key === row.key);
    if (at < 0 || this.#ticked.some((one) => one.row.key === row.key)) return;
    this.#ticked = [...this.#ticked, { row, at, later }];
    const seen = new Promise((done) => setTimeout(done, SEEN)), undo = await upNext.finish(row);
    if (undo) {
      this.back = () => { this.#return(row.key); return undo(); };
      await seen;
    }
    this.#return(row.key);
  }
  /** Any other change to a row, which Ctrl Z takes back. */
  async does(change: Promise<Undo | undefined>) {
    const undo = await change;
    if (undo) this.back = undo;
  }
  /** Stands in the list at once, while `save` puts it into the calendar and answers with its id there. */
  async type(title: string, at: number, allDay: boolean, save: () => Promise<string | undefined>): Promise<boolean> {
    const key = `typed:${++this.#count}`;
    this.#coming = [...this.#coming, { key, title, icon: "check", at, allDay, overdue: false, view: "calendar" }];
    const id = await save().catch(() => undefined);
    if (id) {
      this.#typed = { ...this.#typed, [id]: key };
      await upNext.load();
    }
    this.#coming = this.#coming.filter((one) => one.key !== key);
    return !!id;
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
