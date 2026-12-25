export type Draft = { front: string; back: string; quote: string; tags: string[]; saved: boolean };
const MAX = { cards: 100, front: 10_000, back: 20_000 };
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Whether `quote` is really in the notes, whatever their line breaks. */
export function grounded(quote: string, source: string): boolean {
  const evidence = oneLine(quote);
  return evidence.length > 0 && oneLine(source).includes(evidence);
}

/** The cards in an AI reply. Throws rather than keep a card whose quote is not in the notes. */
export function readDrafts(reply: string, source: string): Draft[] {
  const { cards } = JSON.parse(reply.replace(/^\s*```(?:json)?\s*/, "").replace(/\s*```\s*$/, ""));
  if (!Array.isArray(cards) || cards.length > MAX.cards) throw new Error("The reply holds no list of cards.");
  return cards.map((card) => {
    const { front, back, source_quote: quote, tags } = card ?? {};
    if (typeof front !== "string" || typeof back !== "string" || typeof quote !== "string" || front.length > MAX.front || back.length > MAX.back)
      throw new Error("The reply holds a card that can't be read.");
    if (!grounded(quote, source)) throw new Error("The reply quotes something that is not in your notes, so none of its cards were kept.");
    return { front, back, quote, tags: Array.isArray(tags) ? tags.filter((tag) => typeof tag === "string" && /^\S{1,80}$/.test(tag)) : [], saved: false };
  });
}
