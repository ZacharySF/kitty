/** What a group of settings sends, one after the other: a change made while the one before is on its way waits for it, so that
 *  none is lost and each knows the newest state. */
export class Turns {
  /** What went wrong with the last one. */
  error = $state("");
  /** What the last one says it did. */
  notice = $state("");
  /** What is on its way, by the name it was given. */
  busy = $state("");
  #last: Promise<unknown> = Promise.resolve();

  /** Whether it was done; `done` is then said. */
  run(name: string, work: () => Promise<unknown>, done = ""): Promise<boolean> {
    const turn = this.#last.then(async () => {
      this.busy = name;
      this.error = this.notice = "";
      try {
        await work();
        this.notice = done;
        return true;
      } catch (cause) {
        this.error = (cause as Error).message;
        return false;
      } finally { this.busy = ""; }
    });
    this.#last = turn;
    return turn;
  }
}
