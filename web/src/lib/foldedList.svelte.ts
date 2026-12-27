/** Whether a page's list is folded away, kept from one visit to the next. */
export class FoldedList {
  folded = $state(false);
  #key: string;
  constructor(key: string) {
    this.#key = key;
    try { this.folded = localStorage.getItem(key) === "closed"; } catch { /* Open. */ }
  }
  toggle = () => {
    this.folded = !this.folded;
    try { localStorage.setItem(this.#key, this.folded ? "closed" : "open"); } catch { /* It still folds. */ }
  };
}
