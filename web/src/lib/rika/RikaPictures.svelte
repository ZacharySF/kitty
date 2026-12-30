<script lang="ts">
  import { apiObjectUrl } from "../api";
  import Icon from "../Icon.svelte";

  /**
   * Pictures small, in her field (with `onremove`, an x on each) and in the conversation; a press shows one large, and
   * another press or Escape puts it back. One in the field is shown from its `url`, a sent one from where she keeps it.
   * What he drew stands as he drew it: on the ground of the page, as large as it was.
   */
  type Shown = { width: number; height: number; url?: string; name?: string; drawn?: boolean };
  let { pictures, onremove }: { pictures: Shown[]; onremove?: (index: number) => void } = $props();
  let large = $state(""), drawn = $state(false);
  let dialog: HTMLDialogElement;

  const kept = (name: string) => (node: HTMLImageElement) => {
    let url = "", gone = false;
    apiObjectUrl(`/rika/pictures/${name}`).then((next) => { if (gone) URL.revokeObjectURL(next); else node.src = url = next; },
      () => { node.alt = "This picture is no longer here"; });
    return () => { gone = true; URL.revokeObjectURL(url); };
  };
  function show(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    const image = event.currentTarget.querySelector("img")!;
    large = image.src;
    drawn = image.matches(".drawn");
    if (large) dialog.showModal();
  }
  /** Escape puts the picture back, not the panel she stands in. */
  function keydown(event: KeyboardEvent) {
    if (event.key === "Escape") event.stopPropagation();
  }
</script>

<ul class:draft={onremove}>
  {#each pictures as picture, index (picture.url ?? picture.name)}
    <li>
      <button type="button" class="picture" aria-label="Show the picture" onclick={show}>
        <img class:drawn={picture.drawn} {@attach picture.name ? kept(picture.name) : undefined} src={picture.url} style:width={picture.drawn ? `${picture.width / 2}px` : undefined} width={picture.width} height={picture.height} alt="" draggable="false" />
      </button>
      {#if onremove}<button type="button" class="remove" aria-label="Remove the picture" title="Remove" onclick={() => onremove(index)}><Icon name="close" size={11} /></button>{/if}
    </li>
  {/each}
</ul>
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} aria-label="Picture" onkeydown={keydown} onclick={() => dialog.close()} onclose={() => (large = "")}>
  <button type="button" aria-label="Close">{#if large}<img class:drawn src={large} alt="" />{/if}</button>
</dialog>

<style>
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    position: relative;
    min-width: 0;
  }
  button {
    display: block;
    padding: 0;
    background: none;
  }
  .picture {
    border-radius: min(8px, var(--r-panel));
    cursor: zoom-in;
  }
  .picture img {
    display: block;
    width: auto;
    max-width: 220px;
    height: 132px;
    border: 1px solid var(--hairline);
    border-radius: inherit;
    background: var(--wash);
    object-fit: cover;
  }
  .draft .picture img {
    width: 56px;
    height: 56px;
  }
  .picture img.drawn {
    max-width: 100%;
    height: auto;
    border: 0;
    border-radius: 0;
    background: none;
    mix-blend-mode: multiply;
  }
  /* It is kept dark on white; on a dark page it was the other way round. */
  :global(:root:not([data-scheme="light"])) img.drawn {
    filter: invert(1) hue-rotate(180deg);
    mix-blend-mode: screen;
  }
  /* 24px to press, 18px to see. */
  .remove {
    position: absolute;
    top: -5px;
    right: -5px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 3px solid transparent;
    border-radius: 50%;
    background: var(--solid-panel) padding-box;
    box-shadow: inset 0 0 0 1px var(--hairline);
    color: var(--muted);
  }
  .remove:hover {
    color: var(--ink);
  }
  /* The picture alone, on the dimmed page. */
  :global(:root:root body) dialog {
    padding: 0;
    border: 0;
    background: none;
    box-shadow: none;
    overflow: hidden;
  }
  dialog button {
    cursor: zoom-out;
  }
  dialog img {
    display: block;
    max-width: calc(100vw - 48px);
    max-height: calc(100dvh - 48px);
    border-radius: min(8px, var(--r-panel));
  }
</style>
