<script lang="ts">
  import { onMount } from "svelte";
  import type { Folder, Notebook } from "./place";

  /** Which notebook a page goes in: one press files it. */
  let { title, current, notebooks, folders, onpick, onclose }: {
    title: string;
    current: number | null;
    notebooks: Notebook[]; folders: Folder[];
    onpick: (notebook: number) => void;
    onclose: () => void;
  } = $props();
  let dialog: HTMLDialogElement;
  onMount(() => dialog.showModal());
</script>

<dialog bind:this={dialog} class="workspace-dialog picker" aria-labelledby="place-picker-title" {onclose}>
  <header><h2 id="place-picker-title">Move “{title || "Untitled"}” to</h2></header>
  <ul>
    {#each notebooks as book (book.id)}
      <li><button type="button" class="choice" aria-current={book.id === current ? "true" : undefined} disabled={book.id === current} onclick={() => onpick(book.id)}>{book.title}{#if book.folder_id}<small>{folders.find((folder) => folder.id === book.folder_id)?.title}</small>{/if}</button></li>
    {/each}
  </ul>
  <footer><button type="button" class="button" onclick={onclose}>Cancel</button></footer>
</dialog>

<style>
  .picker { max-width: 400px; }
  h2 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ul { max-height: 50dvh; margin: 0 -8px; padding: 0; overflow: auto; list-style: none; }
  button.choice { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; width: 100%; padding: 10px; border-radius: var(--r-item); background: none; font-weight: 500; text-align: left; }
  small { color: var(--subtle); font-size: var(--fs-label); }
</style>
