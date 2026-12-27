<script lang="ts">
  import type { Snippet } from "svelte";
  import EditDrawer from "../ui/EditDrawer.svelte";

  /** The calendar's one editor: a few fields, the rare ones behind More, Delete and Save at the foot. */
  let { title, closeLabel, autofocus = true, error = "", pending, children, more, actions, onsave, ondelete, onclose }: {
    title: string;
    closeLabel: string;
    /** Off when what was clicked keeps the focus. */
    autofocus?: boolean;
    error?: string;
    pending: boolean;
    children: Snippet;
    more?: Snippet;
    /** Buttons beside Save. */
    actions?: Snippet;
    /** Absent when it can only be read. */
    onsave?: () => void;
    ondelete?: () => void;
    onclose: () => void;
  } = $props();
  const id = $props.id();
  let drawer = $state<EditDrawer>();
  export const focusField = () => drawer?.focusField();
</script>

<EditDrawer bind:this={drawer} {title} {closeLabel} {autofocus} docked {onclose}>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  <form {id} class="fields" onsubmit={(event) => { event.preventDefault(); onsave?.(); }}>
    {@render children()}
    {#if more}
      <details>
        <summary>More</summary>
        <div class="fields">{@render more()}</div>
      </details>
    {/if}
  </form>
  {#snippet footer()}
    {#if ondelete}<button type="button" class="button delete" disabled={pending} onclick={ondelete}>Delete</button>{/if}
    {@render actions?.()}
    {#if onsave}<button type="submit" form={id} class="button primary" disabled={pending}>Save</button>{/if}
  {/snippet}
</EditDrawer>

<style>
  .error-banner {
    margin: 0;
  }
  .fields {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  /* A field is its name over its control; a checkbox reads on one line. */
  .fields :global(> label) {
    display: grid;
    gap: 6px;
    min-width: 0;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .fields :global(> label.check) {
    display: flex;
    align-items: center;
    gap: 9px;
    color: var(--ink);
    font-size: var(--fs-control);
  }
  .fields :global(:is(input:not([type="checkbox"]), textarea)) {
    width: 100%;
    min-width: 0;
  }
  .fields :global(> label > .select-trigger) {
    width: 100%;
  }
  .fields :global(textarea) {
    resize: vertical;
  }
  details > .fields {
    padding-top: 8px;
  }
  .delete {
    margin-right: auto;
  }
  .delete:hover:not(:disabled) {
    color: var(--error);
  }
</style>
