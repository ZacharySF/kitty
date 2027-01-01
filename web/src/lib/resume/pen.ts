import type { At, Step } from "./types";

/**
 * The way from the keyboard to the files. Changes go out one at a time and in order. Typing never waits for an answer:
 * while one is on its way, only the newest wording of a place is kept to be sent next.
 */
type Given = Record<string, unknown> & { step?: Step | Step[] };
type Queued<Answer> = { name: string; given: Given; typed?: { at: At; value: unknown }; left?: boolean; landed?: () => void; done?: (answer: Answer | null) => void };
const same = (a: At, b: At) => JSON.stringify(a) === JSON.stringify(b);

export class Pen<Answer> {
  #queue: Queued<Answer>[] = [];
  #running: Promise<void> | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #send: (name: string, given: Given) => Promise<Answer>;
  #took: (answer: Answer) => void;
  #failed: (error: Error) => void;
  #delay: number;

  /** `send` carries one change and answers; `took` gets each answer, `failed` each refusal. */
  constructor(send: (name: string, given: Given) => Promise<Answer>, { took = () => {}, failed = () => {}, delay = 40 }: { took?: (answer: Answer) => void; failed?: (error: Error) => void; delay?: number } = {}) {
    this.#send = send;
    this.#took = took;
    this.#failed = failed;
    this.#delay = delay;
  }

  /** Typed text for one place, and for the `also` places that say the same. What is typed there in one go, under the same `typed`, is undone together. */
  write(at: At, value: unknown, typed: number, given: Given = {}, also: At[] = []): void {
    const last = this.#queue.at(-1);
    const steps = [at, ...also].map((at): Step => ({ do: "set", at, value, typed }));
    const step = also.length ? steps : steps[0];
    if (last?.typed && !last.left && same(last.typed.at, at)) {
      last.given.step = step;
      last.typed = { at, value };
    } else this.#queue.push({ name: "do", given: { ...given, step }, typed: { at, value } });
    this.#timer ??= setTimeout(() => void this.#run(), this.#delay);
  }

  /** Any other change. Resolves with its own answer, or null when it was refused. `landed` runs as soon as the answer is taken in, before the page shows it. */
  tell(name: string, given: Given = {}, landed?: () => void): Promise<Answer | null> {
    return new Promise((done) => {
      this.#queue.push({ name, given, landed, done });
      void this.#run();
    });
  }

  /** The newest wording typed at this place, until the server has answered it. */
  typed(at: At): unknown {
    return this.#queue.filter((one) => one.typed && same(one.typed.at, at)).at(-1)?.typed?.value;
  }

  /** Text typed at this place has not been answered yet, so an older answer must not replace it. */
  waiting(at: At): boolean {
    return this.typed(at) !== undefined;
  }

  /** Whether anything has not been answered yet. */
  get busy(): boolean {
    return this.#queue.length > 0;
  }

  /** Resolves once everything has been sent and answered. */
  async settled(): Promise<void> {
    while (this.#queue.length) await this.#run();
  }

  /** Forget what has not left yet. */
  drop(): void {
    this.#queue = this.#queue.filter((one) => one.left);
  }

  #run(): Promise<void> {
    this.#rest();
    this.#running ??= this.#drain().finally(() => {
      this.#running = null;
      if (this.#queue.length) void this.#run(); // typed in the last moment of the round before
      else this.#rest();
    });
    return this.#running;
  }

  #rest(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  async #drain(): Promise<void> {
    while (this.#queue.length) {
      const one = this.#queue[0];
      one.left = true; // from here on its text is on the wire; later typing is a change of its own
      let answer: Answer | null = null;
      let refusal: unknown = null;
      try {
        answer = await this.#send(one.name, one.given);
      } catch (error) {
        refusal = error;
      }
      this.#queue.shift();
      if (refusal) this.#failed(refusal instanceof Error ? refusal : new Error(String(refusal)));
      else {
        this.#took(answer as Answer);
        one.landed?.();
      }
      one.done?.(answer);
    }
  }
}
