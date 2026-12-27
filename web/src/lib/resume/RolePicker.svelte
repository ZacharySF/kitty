<script lang="ts">
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";
  import Select from "../ui/Select.svelte";
  import Tile from "../ui/Tile.svelte";
  import { ask } from "./api";
  import type { Against, Desk } from "./desk.svelte";
  import { browse, rolesByFit, rolesNamed, type Field, type Level, type RoleRef } from "./score";
  import type { JobRef } from "./types";

  /**
   * What the open resume is held against: one of the kinds of job whose postings were counted, a job from the list, what a
   * track's postings ask for, or one recruiter's list. Nothing typed: the roles it fits best, then all of them by field.
   */
  let { desk, title, onhold }: { desk: Desk; title: string; onhold: (one: Against) => void } = $props();
  const start = $derived(desk.start!);
  const now = $derived(desk.against[desk.id]);

  let open = $state(false);
  let typed = $state("");
  let level = $state<Level>("intern");
  let fits = $state.raw<(RoleRef & { value: number })[]>([]);
  let named = $state.raw<RoleRef[]>([]);
  let fields = $state.raw<Field[]>([]);
  let jobs = $state.raw<JobRef[]>([]);
  const share = $derived(new Map(fits.map((role) => [role.id, role.value])));
  const best = $derived(fits.filter((role) => role.value > 0).slice(0, 5));

  $effect(() => {
    if (!open || !desk.own) return;
    const kind = level;
    let going = true;
    fits = [];
    void desk.reading().then(async (reading) => {
      if (!going) return;
      fields = browse(reading.kit, kind);
      const found = await rolesByFit(reading, kind, () => going);
      if (going) fits = found;
    }, (error) => { if (going) desk.warn(error); });
    return () => (going = false);
  });
  $effect(() => {
    const [q, kind] = [typed.trim(), level];
    if (!open || !q) return void (named = []);
    void desk.reading().then(({ kit }) => { if (q === typed.trim() && kind === level) named = rolesNamed(kit, q, kind); }, () => {});
  });
  $effect(() => {
    const q = typed.trim();
    if (!open || !start.tracks) return;
    let old = false;
    const timer = setTimeout(() => ask<{ jobs: JobRef[] }>("jobs", { q: q.slice(0, 100) }).then((found) => { if (!old) jobs = found.jobs; }, (error) => { if (!old) desk.warn(error); }), q ? 200 : 0);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  });

  let list = $state<{ close: (refocus?: boolean) => void }>();
  function hold(one: Against) {
    typed = "";
    list?.close();
    onhold(one);
  }
  const role = (one: RoleRef): Against => ({ kind: "counted", id: one.id, name: one.name });
  /** The arrows walk through what is on screen; Enter in the box takes the first. */
  function key(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".pick, summary")].filter((one) => one.checkVisibility());
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "Enter" && at < 0 && typed.trim()) rows[0]?.click();
    else if (!step) return;
    else if (at + step < 0) event.currentTarget.querySelector("input")?.focus();
    else rows[at + step]?.focus();
    event.preventDefault();
  }
</script>

{#snippet rolePick(one: RoleRef, where: boolean)}
  <button type="button" class="pick choice" aria-current={now?.kind === "counted" && now.id === one.id ? "true" : undefined} onclick={() => hold(role(one))}><span><b>{one.name}</b>{#if where}<small>{one.field}</small>{/if}</span>{#if share.has(one.id)}<i>{Math.round(share.get(one.id)! * 100)}</i>{/if}</button>
{/snippet}

<Popover bind:this={list} bind:open label="What to hold it against" class="role-picker">
  {#snippet trigger(props)}<button type="button" class="now choice" title="Change" {...props}>{title}<Icon name="chevron-down" size={16} /></button>{/snippet}
  <!-- svelte-ignore a11y_no_static_element_interactions (the rows are buttons; the arrows only move between them) -->
  <div class="picker" onkeydown={key}>
    <Select label="Kind of job" kind="segments" options={[{ value: "intern", label: "Internship" }, { value: "job", label: "Full-time" }]} value={level} onchange={(value) => (level = value as Level)} />
    <input type="search" data-autofocus aria-label="Find a role or a job" placeholder={start.tracks ? "Find a role or a job" : "Find a role"} autocomplete="off" spellcheck="false" bind:value={typed} />
    {#if typed.trim()}
      {#if named.length}<h4>Roles</h4>{#each named as one (one.id)}{@render rolePick(one, true)}{/each}{/if}
    {:else}
      {#if best.length}<h4>Fits best</h4>{#each best as one (one.id)}{@render rolePick(one, true)}{/each}{/if}
    {/if}
    {#if jobs.length}
      <h4>{typed.trim() ? "Jobs" : "Saved and queued"}</h4>
      {#each typed.trim() ? jobs : jobs.slice(0, 5) as job (job.id)}<button type="button" class="pick choice" onclick={() => hold({ kind: "job", job })}><Tile name={job.company} size={30} /><span><b>{job.title}</b><small>{job.company}</small></span></button>{/each}
    {/if}
    {#if typed.trim()}
      {#if !named.length && !jobs.length}<p>No matches</p>{/if}
    {:else}
      {#if start.tracks?.length}<h4>What your tracks ask for</h4>{#each start.tracks as track (track.name)}<button type="button" class="pick choice" onclick={() => hold({ kind: "track", name: track.name })}><span>{track.name}</span></button>{/each}{/if}
      {#if start.roles.length}
        <details name="lists"><summary class="choice"><span>One recruiter's lists</span><i>{start.roles.length}</i></summary>{#each start.roles as name (name)}<button type="button" class="pick choice" onclick={() => hold({ kind: "role", name })}><span>{name}</span></button>{/each}</details>
      {/if}
      {#if fields.length}<h4>All roles</h4>{/if}
      {#each fields as field (field.name)}
        <details name="field">
          <summary class="choice"><span>{field.name}</span><i>{field.kinds.reduce((sum, kind) => sum + kind.roles.length, 0)}</i></summary>
          {#each field.kinds as kind (kind.name)}
            {#if field.kinds.length > 1}<h5>{kind.name}</h5>{/if}
            {#each kind.roles as one (one.id)}{@render rolePick(one, false)}{/each}
          {/each}
        </details>
      {/each}
    {/if}
  </div>
</Popover>

<style>
  .now {
    display: block;
    max-width: calc(100% + 20px);
    margin: -4px -10px;
    padding: 4px 10px;
    border-radius: min(10px, var(--r-card));
    background: none;
    font-size: calc(var(--fs-control) + 5px);
    font-weight: 650;
    line-height: 1.3;
    text-align: start;
  }
  .now > :global(svg) {
    display: inline;
    margin-left: 8px;
    color: var(--muted);
    vertical-align: -2px;
  }
  .picker {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1px;
    width: min(400px, calc(100vw - 30px));
    max-height: min(620px, 74dvh);
    padding: 7px;
    overflow: hidden auto;
  }
  input {
    width: 100%;
    margin-top: 8px;
  }
  h4,
  h5 {
    margin: 14px 10px 4px;
    color: var(--muted);
    font-size: var(--fs-control);
    font-weight: 500;
  }
  h5 {
    margin-top: 8px;
    color: var(--subtle);
  }
  p {
    margin: 14px 10px;
    color: var(--muted);
  }
  .pick,
  summary {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 34px;
    padding: 5px 10px;
    border-radius: min(10px, var(--r-card));
    background: none;
    text-align: start;
    list-style: none;
    cursor: pointer;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  details > .pick {
    padding-left: 22px;
  }
  .pick > span,
  summary > span {
    flex: 1;
    min-width: 0;
  }
  .pick :is(b, small) {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pick b {
    font-weight: 500;
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  i {
    color: var(--muted);
    font-style: normal;
    font-variant-numeric: tabular-nums;
  }
</style>
