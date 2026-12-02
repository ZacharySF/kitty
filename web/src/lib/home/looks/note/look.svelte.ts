import { onDestroy } from "svelte";
import { Dictation } from "./dictation.svelte";
import { NoteDraft, noteFeed } from "./feed.svelte";
import { savesOnEnter } from "./notes";

/**
 * What every quick note look shares: its notes, its one field and, with the voice module,
 * dictation into that field. `submit` is the field's form's submit (Enter or the save
 * button): spoken words still being transcribed are waited for, then the note is saved.
 * `keydown` goes on the field: Enter saves (Shift+Enter is a new line), Escape drops
 * what is being said.
 */
export function noteLook() {
  const feed = noteFeed();
  const draft = new NoteDraft(feed);
  const dictation = new Dictation((text) => (draft.text = text));
  onDestroy(() => dictation.dispose());

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    await dictation.finish();
    return draft.submit();
  }
  function keydown(event: KeyboardEvent & { currentTarget: HTMLInputElement | HTMLTextAreaElement }) {
    if (savesOnEnter(event)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    } else if (event.key === "Escape" && dictation.active) {
      event.preventDefault();
      event.stopPropagation();
      dictation.cancel();
    }
  }
  return { feed, draft, dictation, submit, keydown };
}
