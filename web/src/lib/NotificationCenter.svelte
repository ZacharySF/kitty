<script lang="ts">
  import Icon from "./Icon.svelte";
  import { notifier } from "./notifications.svelte";
  import { SOURCE_LABEL, type Notice } from "./notify";

  /** What came in, newest first, beside the sidebar's bell: open one, or clear it. */
  let { onopen }: { onopen: (notice: Notice) => void } = $props();
  let panel = $state<HTMLElement>();
  const items = $derived([...notifier.visible].reverse());

  function open(notice: Notice) {
    notifier.read(notice.key);
    notifier.drawer = false;
    onopen(notice);
  }
  function outside(event: PointerEvent) {
    const target = event.target as Element;
    if (notifier.drawer && !panel?.contains(target) && !target.closest?.("[data-notification-anchor]")) notifier.drawer = false;
  }
  function key(event: KeyboardEvent) {
    if (event.key !== "Escape" || !notifier.drawer) return;
    event.preventDefault();
    notifier.drawer = false;
    document.querySelector<HTMLElement>("[data-notification-anchor]")?.focus();
  }
  const when = (notice: Notice) => {
    const due = new Date(notice.due);
    return Number.isNaN(due.getTime()) ? "" : due.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  };
  /** Clearing a job reminder finishes it; clearing a goal match says it does not matter. */
  const clears = (notice: Notice) => (notice.target.kind === "job" ? "Done" : notice.target.kind === "rika" && notice.target.goal_id !== null ? "Not relevant" : "Dismiss");
</script>

<svelte:window onpointerdown={outside} onkeydown={key} />
{#if notifier.drawer}
  <div class="notices" role="dialog" aria-label="Notifications" bind:this={panel}>
    <header>
      <h2>Notifications</h2>
      {#if notifier.unread}<button type="button" class="text-button" onclick={() => notifier.markAllRead()}>Mark all read</button>{/if}
    </header>
    <ul>
      {#each items as notice (notice.key)}
        {@const unread = !notifier.ledger.read.includes(notice.key)}
        <li class:unread>
          <button type="button" class="item" onclick={() => open(notice)}>
            <strong>{notice.title}{#if unread}<span class="sr-only">, unread</span>{/if}</strong>
            {#if notice.body}<span>{notice.body}</span>{/if}
            <small>{SOURCE_LABEL[notice.source]} · {when(notice)}{notifier.ledger.held.includes(notice.key) ? " · held" : ""}</small>
          </button>
          <button type="button" class="icon-button" onclick={() => notifier.clear(notice)} title={clears(notice)} aria-label={`${clears(notice)}: ${notice.title}`}><Icon name={notice.target.kind === "job" ? "check" : "close"} size={15} /></button>
        </li>
      {:else}
        <li class="none">Nothing new.</li>
      {/each}
    </ul>
    {#if notifier.error}<p class="error" role="status">{notifier.error}</p>{/if}
  </div>
{/if}

<style>
  .notices {
    position: absolute;
    top: 0;
    left: calc(100% + var(--gap));
    display: flex;
    flex-direction: column;
    width: min(360px, calc(100vw - 280px));
    max-height: min(640px, 100%);
    border: 1px solid var(--hairline);
    border-radius: var(--r-panel);
    background: var(--solid-panel);
    box-shadow: var(--overlay-shadow);
    animation: arrive var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  @keyframes arrive {
    from {
      opacity: 0;
      translate: -8px 0;
    }
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    min-height: 52px;
    padding: 0 16px;
    border-bottom: 1px solid var(--hairline);
  }
  h2 {
    margin: 0;
  }
  ul {
    min-height: 0;
    margin: 0;
    padding: 6px;
    overflow: auto;
    list-style: none;
  }
  li {
    position: relative;
    display: flex;
    align-items: center;
    gap: 4px;
    padding-right: 6px;
    border-radius: var(--r-item);
  }
  li:not(.none):hover {
    background: var(--wash);
  }
  /* Unread: the accent's square, as on the bell. */
  .unread::before {
    content: "";
    position: absolute;
    top: 17px;
    left: 9px;
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: var(--accent);
  }
  .item {
    display: grid;
    flex: 1;
    gap: 2px;
    min-width: 0;
    padding: 9px 4px 9px 24px;
    background: none;
    font-size: var(--fs-control);
    text-align: left;
  }
  .item :is(strong, span:not(.sr-only)) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  strong {
    font-weight: 550;
  }
  .item > :is(span, small) {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  li .icon-button {
    opacity: 0;
  }
  li:is(:hover, :focus-within) .icon-button {
    opacity: 1;
  }
  .none {
    padding: 14px 10px;
    color: var(--muted);
  }
  .error {
    margin: 0;
    padding: 8px 16px;
    color: var(--warning);
    font-size: var(--fs-label);
  }
  @media (hover: none) {
    li .icon-button {
      opacity: 1;
    }
  }
  /* On a phone the sidebar is a sheet; they lie over it. */
  @media (max-width: 760px) {
    .notices {
      position: fixed;
      inset: var(--gap) var(--gap) auto;
      z-index: 38;
      width: auto;
      max-height: calc(100dvh - 80px);
    }
  }
</style>
