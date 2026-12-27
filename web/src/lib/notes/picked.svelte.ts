/** Several rows of a list chosen together. A range runs from the last row that was pressed or added. */
export class Picked {
  #keys = $state.raw<ReadonlySet<string>>(new Set());
  #from = "";
  has = (key: string) => this.#keys.has(key);
  get some() { return this.#keys.size > 0; }
  /** The next range starts at this row. */
  from(key: string) { this.#from = key; }
  /** Adds a row or takes it away. The first one joins the row `also`, which shows as chosen already. */
  toggle(key: string, also = "") {
    const keys = new Set(this.#keys);
    if (!keys.size && also && also !== key) keys.add(also);
    if (!keys.delete(key)) keys.add(key);
    this.#keys = keys;
    this.#from = key;
  }
  /** Every row between the start and `to`, in place of what was chosen; `order` is the rows as they stand. */
  range(to: string, order: readonly string[], start = "") {
    if (!order.includes(this.#from)) this.#from = order.includes(start) ? start : to;
    const ends = [order.indexOf(this.#from), order.indexOf(to)].sort((a, b) => a - b);
    this.#keys = new Set(order.slice(ends[0], ends[1] + 1));
  }
  all(order: readonly string[]) { this.#keys = new Set(order); }
  clear() { if (this.#keys.size) this.#keys = new Set(); }
}
