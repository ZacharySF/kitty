/** What the bar's field looks for among the handwriting, between the field and the page that shows it. */
export type HandHit = { line: number; page: number; title: string; text: string };
class Sought {
  /** While it is typed: the page in sight shows the words where they stand on it. */
  typed = $state.raw<{ words: string; hits: readonly HandHit[] } | null>(null);
  /** The line the page in sight already shows lit: the list leaves it out. */
  here = $state(0);
  /** One was opened: its page goes to the spot, and takes this. */
  opened = $state.raw<{ words: string; hit: HandHit } | null>(null);
  open(words: string, hit: HandHit) {
    this.opened = { words, hit };
    location.hash = `#notes/${hit.page}`;
  }
}
export const sought = new Sought();
