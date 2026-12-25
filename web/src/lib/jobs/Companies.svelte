<script lang="ts">
  import { onMount } from "svelte";
  import { api, safeUrl, type TaskRecord } from "../api";
  import Icon from "../Icon.svelte";
  import SidePanel from "../SidePanel.svelte";
  import Tile from "../ui/Tile.svelte";
  import { finish } from "./run";

  /** Companies found in public lists. Add puts one on the watchlist, whose job boards the sources read. */
  let { demo = false, onclose }: { demo?: boolean; onclose: () => void } = $props();
  type Company = { id: number; display_name: string; area: string | null; reason: string | null; board_url: string | null; website: string | null };
  let found = $state<Company[] | null>(null);
  let watched = $state(0);
  let looking = $state(false);
  let error = $state("");
  let gone = false;

  async function load() {
    const data = await api<{ candidates: Company[]; watchlist: unknown[] }>("/finder?decision=pending");
    found = data.candidates;
    watched = data.watchlist.length;
  }
  async function attempt(work: () => Promise<unknown>) {
    error = "";
    try {
      await work();
    } catch (cause) {
      if (!gone) error = (cause as Error).message;
    }
  }
  const look = () => attempt(async () => {
    looking = true;
    try {
      const { task } = await api<{ task: TaskRecord }>("/finder/run", { confirm: true, cap: 15 });
      if (await finish(task, () => gone, "The search did not finish.")) await load();
    } finally {
      looking = false;
    }
  });
  const decide = (company: Company, what: "approve" | "reject") => attempt(async () => {
    await api(`/finder/${company.id}/${what}`, { confirm: true });
    found = (found ?? []).filter((item) => item.id !== company.id);
    if (what === "approve") watched += 1;
  });
  const link = (company: Company) => safeUrl(company.board_url ?? "") ?? safeUrl(company.website ?? "");
  onMount(() => {
    void attempt(load);
    return () => (gone = true);
  });
</script>

<SidePanel title="Companies" closeLabel="Close companies" {onclose}>
  <button type="button" class="button" disabled={demo || looking} title={demo ? "The demo stays off the network" : "Reads free public lists"} onclick={look}><Icon name="search" size={15} />{looking ? "Looking…" : "Look for companies"}</button>
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  {#if found}
    <ul aria-label="Companies found">
      {#each found as company (company.id)}
        {@const url = link(company)}
        <li>
          <Tile name={company.display_name} size={36} />
          <div>
            {#if url}<a href={url} target="_blank" rel="noopener noreferrer">{company.display_name}</a>{:else}<b>{company.display_name}</b>{/if}
            <span title={company.reason}>{company.reason ?? company.area ?? ""}</span>
          </div>
          <button type="button" class="button" aria-label={`Add ${company.display_name}`} onclick={() => decide(company, "approve")}>Add</button>
          <button type="button" class="icon-button" aria-label={`Not ${company.display_name}`} title="Not this one" onclick={() => decide(company, "reject")}><Icon name="close" size={14} /></button>
        </li>
      {/each}
    </ul>
    {#if !found.length && !looking}<p class="muted">None waiting.</p>{/if}
    {#if watched}<p class="muted">You watch {watched} {watched === 1 ? "company" : "companies"}.</p>{/if}
  {/if}
</SidePanel>

<style>
  ul {
    display: grid;
    gap: 14px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  div {
    flex: 1;
    min-width: 0;
    margin-left: 4px;
  }
  a,
  b,
  span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  a,
  b {
    color: var(--ink);
    font-weight: 600;
  }
  a:not(:hover) {
    text-decoration: none;
  }
  div span {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  p {
    margin: 0;
  }
</style>
