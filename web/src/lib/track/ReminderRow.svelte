<script lang="ts">
  import { tick } from "svelte";
  import { api } from "../api";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import { reminderText, whenWords, type Reminder } from "./board";
  import type { Run } from "./run";

  /** One reminder: tick it off, put it off a day, or change it in place. */
  let { item, run, ontitle }: { item: Reminder; run: Run; /** Opens what it is about; its title is then a line of its own. */ ontitle?: () => void } = $props();
  const late = $derived(Date.parse(item.due_at) < Date.now());
  let draft = $state<{ note: string; day: string } | null>(null);
  let field = $state<HTMLInputElement>();
  const day = (value: string) => new Intl.DateTimeFormat("en-CA").format(new Date(value));

  async function done(box: HTMLInputElement) {
    if (!(await run(() => api(`/reminders/${item.id}/complete`, {})))) box.checked = false;
  }
  const later = () => run(async () => {
    const { previous } = await api<{ previous: string }>(`/reminders/${item.id}/snooze`, {});
    return { said: `${reminderText(item)}: a day later`, undo: () => api(`/reminders/${item.id}`, { date: previous }) };
  });
  const remove = () => run(async () => {
    const { reminder } = await api<{ reminder: unknown }>(`/reminders/${item.id}/delete`, {});
    return { said: `Deleted: ${reminderText(item)}`, undo: () => api("/reminders/restore", { reminder }) };
  });
  async function change() {
    draft = { note: reminderText(item), day: day(item.due_at) };
    await tick();
    field?.focus();
  }
  function save(event: SubmitEvent) {
    event.preventDefault();
    const next = draft;
    if (!next) return;
    draft = null;
    void run(() => api(`/reminders/${item.id}`, { note: next.note, ...(next.day === day(item.due_at) ? {} : { date: new Date(`${next.day}T12:00`).toISOString() }) }));
  }
</script>

<li>
  {#if draft}
    <form onsubmit={save}>
      <input bind:this={field} aria-label="Reminder text" required maxlength="20000" bind:value={draft.note} onkeydown={(event) => { if (event.key === "Escape") { event.stopPropagation(); draft = null; } }} />
      <input type="date" aria-label="Reminder day" required bind:value={draft.day} />
      <button class="button">Save</button>
    </form>
  {:else}
    <input type="checkbox" aria-label={`Done: ${reminderText(item)}${ontitle ? `, ${item.label}` : ""}`} title="Done" onchange={(event) => done(event.currentTarget)} />
    <span class="text">
      {#if ontitle}<button type="button" class="open" onclick={ontitle}>{item.label}</button>{/if}
      <span class:sub={!!ontitle}>{reminderText(item)}<time class:late datetime={item.due_at}>{whenWords(item.due_at)}</time></span>
    </span>
    <button type="button" class="text-button" title="A day later" aria-label={`Later: ${reminderText(item)}`} onclick={later}>Later</button>
    <OverflowMenu label={`More for ${reminderText(item)}`} items={[{ label: "Change", onselect: () => void change() }, { label: "Delete", danger: true, onselect: () => void remove() }]} />
  {/if}
</li>

<style>
  li {
    display: flex;
    align-items: center;
    gap: 11px;
    min-height: 44px;
    padding: 5px 0;
  }
  .text {
    display: grid;
    flex: 1;
    gap: 1px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .open {
    padding: 0;
    background: none;
    font: 600 14.5px / 1.35 var(--font-ui);
    text-align: left;
  }
  .open:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .sub {
    color: var(--muted);
    font-size: 13.5px;
  }
  time {
    margin-left: 8px;
    color: var(--muted);
  }
  .late {
    color: var(--warning);
  }
  form {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    gap: 6px;
  }
  form input:first-child {
    flex: 1 1 100%;
  }
  form input[type="date"] {
    flex: 1;
  }
</style>
