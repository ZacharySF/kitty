<script lang="ts" module>
  export type Question = { title: string; text?: string; confirm: string; run: () => void | Promise<void> };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /** One question before something that costs money, leaves the machine or cannot be undone. Cancel has the focus. */
  let { children }: { /** Fields the answer depends on; the dialog does not confirm while one is invalid. */ children?: Snippet } = $props();
  const pane = useWorkspaceContext();
  const uid = $props.id();
  let question = $state<Question | null>(null);
  let dialog: HTMLDialogElement;
  let cancel: HTMLButtonElement;

  export function ask(next: Question) {
    if (!pane.active) return;
    question = next;
    dialog.showModal();
    cancel.focus();
  }
  function confirm(event: SubmitEvent) {
    event.preventDefault();
    const run = question?.run;
    dialog.close();
    void run?.();
  }
  $effect(() => {
    if (!pane.active) dialog.close();
  });
</script>

<dialog bind:this={dialog} aria-labelledby={`${uid}-title`} onclose={() => (question = null)}>
  <form onsubmit={confirm}>
    <h2 id={`${uid}-title`}>{question?.title}</h2>
    {#if question?.text}<p>{question.text}</p>{/if}
    {@render children?.()}
    <footer>
      <button bind:this={cancel} type="button" class="button" onclick={() => dialog.close()}>Cancel</button>
      <button class="button primary">{question?.confirm}</button>
    </footer>
  </form>
</dialog>

<style>
  dialog {
    width: min(440px, calc(100vw - 24px));
  }
  form {
    display: grid;
    gap: 12px;
  }
  h2,
  p {
    margin: 0;
  }
  p {
    color: var(--muted);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 6px;
  }
</style>
