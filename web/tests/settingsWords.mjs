// Settings' words (src/lib/settings/Word.svelte) as a person uses them.
/** Writes `text` over the word and takes it. */
export async function writeOver(word, text) {
  await word.click();
  await word.page().keyboard.type(text);
  await word.page().keyboard.press("Enter");
}
/** The other of two values: the word is pressed, and pressed again. */
export async function turn(word) {
  await word.click();
  await word.click({ delay: 20 });
}
/** Waits until the word says `value`. */
export async function says(word, value) {
  for (let tries = 0; ; tries += 1) {
    const now = await word.inputValue();
    if (now === value) return;
    if (tries > 100) throw new Error(`the word says "${now}", not "${value}"`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
/** Something grave: the first press says what it does, the second does it. */
export async function doIt(button) {
  await button.click();
  await button.press("Enter");
}
