<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import Icon from "../Icon.svelte";

  /** The page's one kind of dialog: a title, a form, and its actions at the foot. Escape and × close it. */
  let { title, error = "", onclose, onsubmit, children, actions }: {
    title: string;
    error?: string;
    onclose: () => void;
    onsubmit?: () => void;
    children: Snippet;
    actions?: Snippet;
  } = $props();
  const id = $props.id();
  let dialog: HTMLDialogElement;
  onMount(() => dialog.showModal());
</script>

<dialog bind:this={dialog} class="workspace-dialog" aria-labelledby={id} {onclose}>
  <header>
    <h2 {id}>{title}</h2>
    <button type="button" class="icon-button" aria-label="Close" onclick={() => dialog.close()}><Icon name="close" size={15} /></button>
  </header>
  <form onsubmit={(event) => { event.preventDefault(); onsubmit?.(); }}>
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    {@render children()}
    {#if actions}<footer>{@render actions()}</footer>{/if}
  </form>
</dialog>

<style>
  dialog {
    width: min(480px, calc(100vw - 24px));
  }
  p {
    margin: 0;
  }
  footer {
    margin-top: 4px;
  }
</style>
