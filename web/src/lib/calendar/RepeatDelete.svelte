<script lang="ts">
  import type { DeleteScope } from "./eventDelete";

  /** Deleting a repeating event or task asks which of its days go. */
  let { title, onchoose, onclose }: { title: string; onchoose: (scope: DeleteScope) => void; onclose: () => void } = $props();
  const id = $props.id();
  function modal(node: HTMLDialogElement) {
    const previous = document.activeElement as HTMLElement | null;
    node.showModal();
    return { destroy: () => previous?.isConnected && previous.focus({ preventScroll: true }) };
  }
</script>

<dialog use:modal aria-labelledby={id} {onclose} onpointerdown={(event) => event.target === event.currentTarget && onclose()}>
  <h2 {id}>Delete “{title}”?</h2>
  <div class="choices">
    <button type="button" class="button" onclick={() => onchoose("this")}>This one</button>
    <button type="button" class="button" onclick={() => onchoose("future")}>This and later</button>
    <button type="button" class="button" onclick={() => onchoose("all")}>All of them</button>
  </div>
  <button type="button" class="text-button" onclick={onclose}>Keep</button>
</dialog>

<style>
  dialog {
    width: min(300px, calc(100vw - 24px));
  }
  h2 {
    margin: 0 0 16px;
    overflow-wrap: anywhere;
  }
  .choices {
    display: grid;
    gap: 8px;
    margin-bottom: 8px;
  }
  .text-button {
    width: 100%;
    justify-content: center;
    color: var(--muted);
  }
</style>
