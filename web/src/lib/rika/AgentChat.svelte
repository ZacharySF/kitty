<script lang="ts">
  import { api } from "../api";
  import EditDrawer from "../ui/EditDrawer.svelte";
  import { places, type AgentChat, type AgentTurn, type ChatPlace } from "./places.svelte";

  /** One chat with a coding agent, beside the page: from the line a link named, its steps folded away. */
  let { place }: { place: ChatPlace } = $props();
  let chat = $state<AgentChat | null>(null);
  let error = $state("");
  let busy = $state(false);

  async function load(from: ChatPlace, more = false) {
    busy = true;
    error = "";
    try {
      const query = new URLSearchParams({ id: from.id, line: String(from.line), ...(from.subagent ? { subagent: from.subagent } : {}) });
      const found = await api<AgentChat>(`/rika/reach/chat?${query}`);
      chat = more && chat ? { ...chat, turns: [...chat.turns, ...found.turns], next_line: found.next_line } : found;
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  $effect(() => { void load(place); });
  /** Another part of the chat in the same panel, which keeps the keyboard: the pressed control may be gone. */
  function go(event: MouseEvent, next: ChatPlace) {
    (event.currentTarget as HTMLElement).closest<HTMLElement>('[role="dialog"]')?.focus();
    places.chat = next;
  }

  type Block = { key: number; turn: AgentTurn } | { key: number; steps: AgentTurn[] };
  /** What was said, with the tool calls between two answers as one line to open. */
  const blocks = $derived((chat?.turns ?? []).reduce<Block[]>((all, turn, key) => {
    const last = all.at(-1);
    if (turn.who !== "tool") all.push({ key, turn });
    else if (last && "steps" in last) last.steps.push(turn);
    else all.push({ key, steps: [turn] });
    return all;
  }, []));
  const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;
  const file = (path: string) => `file:${path.split("/").map(encodeURIComponent).join("/").replace(/^%7E/, "~")}`;
</script>

<EditDrawer wide title={chat?.title ?? "Chat"} meta={chat ? [chat.subagent || chat.agent, chat.folder, chat.day].filter(Boolean).join(" · ") : ""} onclose={() => (places.chat = null)}>
  {#if chat}
    {#if place.line || place.subagent}
      <button type="button" class="text-button" onclick={(event) => go(event, { id: place.id, subagent: place.line ? place.subagent : "", line: 0 })}>{place.line ? "From the beginning" : "The whole chat"}</button>
    {/if}
    {#if chat.changed.length}
      <details>
        <summary>{count(chat.changed_files, "file")} changed</summary>
        <ul>{#each chat.changed as path (path)}<li><button type="button" class="text-button" title={path} onclick={() => void places.follow(file(path))}>{path}</button></li>{/each}</ul>
      </details>
    {/if}
    {#if chat.subagents.length}
      <details>
        <summary>{count(chat.subagents.length, "subagent")}</summary>
        <ul>{#each chat.subagents as item (item.name)}<li><button type="button" class="text-button" title={item.task} onclick={(event) => go(event, { id: place.id, subagent: item.name, line: 0 })}>{item.name}</button></li>{/each}</ul>
      </details>
    {/if}
    {#each blocks as block (block.key)}
      {#if "steps" in block}
        <details>
          <summary>{count(block.steps.length, "step")}</summary>
          <ul>{#each block.steps as step, index (index)}<li>{step.text}</li>{/each}</ul>
        </details>
      {:else}<p class={block.turn.who} title={block.turn.at}>{block.turn.text}</p>{/if}
    {/each}
    {#if chat.next_line}<button type="button" class="button" disabled={busy} onclick={() => void load({ ...place, line: chat!.next_line! }, true)}>{busy ? "Loading…" : "More"}</button>{/if}
  {:else if !error}<p class="summary" role="status">Loading…</p>{/if}
  {#if error}<p class="bad" role="alert">{error}</p>{/if}
</EditDrawer>

<style>
  p {
    margin: 0;
    color: var(--ink);
    white-space: pre-wrap;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }
  .you,
  .task {
    justify-self: end;
    align-self: flex-end;
    max-width: 88%;
    padding: 8px 13px;
    border-radius: min(12px, var(--r-panel));
    background: var(--wash);
  }
  .task,
  .summary {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .bad {
    color: var(--error);
  }
  details {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  summary {
    min-height: 24px;
    font-weight: 400;
    cursor: pointer;
  }
  ul {
    display: grid;
    gap: 2px;
    margin: 4px 0 6px;
    padding: 0 0 0 14px;
    list-style: none;
  }
  li {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  li button {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .text-button,
  .button {
    align-self: flex-start;
  }
</style>
