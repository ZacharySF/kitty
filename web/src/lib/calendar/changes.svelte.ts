import type { DeleteScope } from "./eventDelete";

/** How an opened thing may be left: all is kept, it waits for an answer, or something could not be saved. */
export type Left = "kept" | "asked" | "failed";
type Asked<Name> = { at: number; scopes: DeleteScope[]; answer: (scope: DeleteScope) => void; line?: Name };

/** Everything that is under way in an opened thing: lines typed and not kept yet, the question which days are meant, saving. */
export class Changes<Name extends string> {
  private lines = $state<Partial<Record<Name, string>>>({});
  /** Lines given to `take` as they stand: they are not given twice. */
  private given = new Set<Name>();
  private work: Promise<unknown> = Promise.resolve();
  private failed = false;
  asked = $state.raw<Asked<Name> | null>(null);
  /** What was answered holds for the changes after it, while the thing is open. */
  private meant: DeleteScope | null = null;
  /** `take` gets a line once it is left. */
  constructor(private said: () => Record<Name, string>, private take: (name: Name, text: string) => void) {}

  text = (name: Name) => this.lines[name] ?? this.said()[name];
  write = (name: Name, text: string) => {
    this.lines[name] = text;
    this.given.delete(name);
  };
  /** Gone back into, a line that could not be saved is tried again. */
  enter = (name: Name) => { this.given.delete(name); };
  drop = (name: Name) => {
    delete this.lines[name];
    this.given.delete(name);
  };
  leave = (name: Name) => {
    const text = this.lines[name];
    if (text === undefined || this.given.has(name)) return;
    if (text.trim() === this.said()[name].trim()) return this.drop(name);
    this.given.add(name);
    this.take(name, text.trim());
  };

  /** Asks once for which days a change is, when there is a choice. */
  ask = (scopes: DeleteScope[], then: (scope: DeleteScope) => void, line?: Name) => {
    if (scopes.length === 1) return then(scopes[0]);
    if (this.meant && scopes.includes(this.meant)) return then(this.meant);
    this.asked = { at: performance.now(), scopes, line, answer: (scope) => { this.meant = scope; this.asked = null; then(scope); } };
  };
  /** Saves; `save` answers false when it could not. A line written on meanwhile stays. */
  keep = (save: () => Promise<boolean>, line?: Name) => {
    const text = line && this.lines[line];
    const saved = save().then((ok) => {
      if (!ok) this.failed = true;
      else if (line && this.lines[line] === text) this.drop(line);
    });
    this.work = Promise.all([this.work, saved]);
  };
  /**
   * Before it closes: a question left without an answer takes its change back, every line is given, everything is saved.
   * `since` is when the press or key came that leaves it: a question that same press brought up has not been seen yet.
   */
  finish = async (since: number): Promise<Left> => {
    if (this.asked && this.asked.at < since) {
      if (this.asked.line) this.drop(this.asked.line);
      this.asked = null;
    } else if (!this.asked) for (const name of Object.keys(this.lines) as Name[]) this.leave(name);
    if (this.asked) return "asked";
    await this.work;
    if (!this.failed) return "kept";
    this.failed = false;
    return "failed";
  };
}
