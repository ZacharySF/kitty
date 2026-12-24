/**
 * A tick box whose change is saved elsewhere. When saving fails the state it stands for did not change, so Svelte does
 * not write `checked` again and the box would keep the tick: `real()` puts it back.
 */
export async function tickBox(event: Event & { currentTarget: HTMLInputElement }, saved: Promise<boolean>, real: () => boolean): Promise<void> {
  const box = event.currentTarget;
  if (!(await saved)) box.checked = real();
}
