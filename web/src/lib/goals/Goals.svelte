<script lang="ts">
  import { onMount } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import EmptyState from "../EmptyState.svelte";
  import { FoldedList } from "../foldedList.svelte";
  import Icon from "../Icon.svelte";
  import Loader from "../Loader.svelte";
  import PageActions from "../PageActions.svelte";
  import { useFocus } from "../rika/focus.svelte";
  import { isView, type View } from "../workspace";
  import { usePageList, usePageMenu, useWorkspaceContext } from "../workspaceContext.svelte";
  import { listGoals, loadGoal } from "./api";
  import GoalDetail from "./GoalDetail.svelte";
  import GoalForm from "./GoalForm.svelte";
  import { daysLeftLabel, dueWord, goalFromHash, goalHash, percent, statusLabel, type Goal, type GoalPart, type Id, type LinkKind } from "./goals";

  /** The goals at the left, the open one at the right; a phone shows one at a time. `#goals/<id>` opens one goal. */
  let { revision = 0, onview, onopenjob }: { revision?: number; onview: (view: View) => unknown; onopenjob: (id: number) => void } = $props();
  const pane = useWorkspaceContext();

  let goals = $state<Goal[] | null>(null);
  let selected = $state<string | null>(goalFromHash(location.hash));
  let detail = $state<Goal | null>(null);
  /** On a phone: the open goal instead of the list. */
  let reading = $state(goalFromHash(location.hash) !== null);
  let archived = $state(false);
  let error = $state("");
  /** The form in its dialog; `goal` null makes a new one. */
  let editor = $state<{ goal: Goal | null; part?: GoalPart } | null>(null);

  const shown = $derived(goals?.filter((goal) => archived || goal.status !== "dropped") ?? null);
  const hidden = $derived(goals?.some((goal) => goal.status === "dropped") ?? false);
  useFocus(() => detail ? { kind: "goal", id: detail.id, title: detail.title,
    detail: [statusLabel(detail.status), `${percent(detail.progress)}% done`, daysLeftLabel(detail.days_left), `${detail.links_count} linked`].filter(Boolean).join(" · ") } : null);
  usePageMenu(() => hidden ? [{ label: "Archived", checked: archived, onselect: toggleArchived }] : []);

  const list = new FoldedList("kitty.goals.list"), phone = new MediaQuery("(max-width: 760px)");
  usePageList(() => phone.current || shown?.length === 0 ? null : { label: "goals", folded: list.folded, open: detail?.title ?? "", toggle: list.toggle });

  let listRequest = 0;
  async function loadList() {
    const serial = ++listRequest;
    try {
      const found = await listGoals();
      if (serial !== listRequest) return;
      goals = found;
      const open = found.find((goal) => String(goal.id) === selected);
      // A link to an archived goal shows where it is in the list; one to a goal that is gone opens the first instead.
      if (open?.status === "dropped") archived = true;
      if (!open) { selected = null; reading = false; openFirst(); }
    } catch (cause) {
      if (serial === listRequest) error = (cause as Error).message;
    }
  }

  let detailRequest = 0;
  async function loadDetail(id: string | null) {
    const serial = ++detailRequest;
    if (!id) {
      detail = null;
      return;
    }
    try {
      const goal = await loadGoal(id);
      if (serial === detailRequest) detail = goal;
    } catch (cause) {
      if (serial === detailRequest) error = (cause as Error).message;
    }
  }

  $effect(() => {
    void revision;
    void loadList();
  });
  $effect(() => {
    const id = selected;
    void loadDetail(id);
  });

  function choose(id: Id) {
    selected = String(id);
    reading = true;
    address();
  }
  function address() {
    if (pane.active) history.replaceState(history.state, "", selected ? goalHash(selected) : "#goals");
  }
  function openFirst() {
    selected = shown?.[0] ? String(shown[0].id) : null;
  }
  /** The open goal left the list (archived, deleted): the first one takes its place, and a phone goes back to the list. */
  function leave() {
    openFirst();
    reading = false;
    address();
  }
  function toggleArchived() {
    archived = !archived;
    if (!archived && detail?.status === "dropped") leave();
  }
  /** Any change answers with the goal as it is now; the list keeps its summary in step. */
  function changed(goal: Goal) {
    detail = goal;
    const { links: _links, suggestions: _suggestions, ...summary } = goal;
    goals = goals?.some((item) => String(item.id) === String(goal.id))
      ? goals.map((item) => (String(item.id) === String(goal.id) ? summary : item))
      : [...(goals ?? []), summary];
    if (goal.status === "dropped" && !archived) leave();
  }
  function saved(goal: Goal) {
    editor = null;
    changed(goal);
    choose(goal.id);
    void loadList();
  }
  function deleted(id: Id) {
    goals = goals?.filter((goal) => String(goal.id) !== String(id)) ?? null;
    leave();
  }
  function open(item: { kind: LinkKind; ref: string; view: string | null }) {
    if (item.kind === "job" && /^\d+$/.test(item.ref)) onopenjob(Number(item.ref));
    else if (item.view && isView(item.view)) onview(item.view);
  }

  onMount(() => {
    // A deep link (a brief item, a notification) while Goals is already open picks that goal.
    const follow = () => {
      const id = goalFromHash(location.hash);
      if (!pane.active || !id) return;
      selected = id;
      reading = true;
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  });
</script>

<PageActions>
  <button type="button" class="button primary" onclick={() => (editor = { goal: null })}><Icon name="plus" size={15} />New goal</button>
</PageActions>

{#snippet problem()}
  {#if error}<p class="error-banner" role="alert">{error}<button type="button" class="button" onclick={() => { error = ""; void loadList(); void loadDetail(selected); }}>Try again</button></p>{/if}
{/snippet}

{#if shown?.length}
  <section class="split-page goals" data-fills-window data-folded={list.folded ? "" : undefined} data-open={reading ? "" : undefined} aria-label="Goals">
    <nav class="list" aria-label="Your goals">
      <ul class="row-list">
        {#each shown as goal (goal.id)}
          <li>
            <button type="button" class="goal choice" class:quiet={goal.status !== "active"} aria-current={String(goal.id) === selected ? "true" : undefined}
              onclick={() => choose(goal.id)}>
              <span class="title">{goal.title}</span><small class:late={dueWord(goal) === "Overdue"}>{dueWord(goal)}</small>
              <span class="meter" role="img" aria-label={`${percent(goal.progress)}%`} style:--share={goal.progress}><i></i></span>
            </button>
          </li>
        {/each}
      </ul>
    </nav>
    <div class="detail">
      {@render problem()}
      {#if detail && String(detail.id) === selected}
        {#key detail.id}
          <GoalDetail goal={detail} onchange={changed} ondeleted={deleted} onedit={(part) => detail && (editor = { goal: detail, part })} onopen={open} onback={() => (reading = false)} />
        {/key}
      {/if}
    </div>
  </section>
{:else}
  <section aria-label="Goals">
    {@render problem()}
    {#if shown}<EmptyState title="No goals yet" />{:else if !error}<Loader label="Loading goals…" />{/if}
  </section>
{/if}

{#if editor}
  <GoalForm goal={editor.goal} part={editor.part} onsaved={saved} onclose={() => (editor = null)} />
{/if}

<style>
  .goals {
    --split: 320px;
  }
  li {
    padding: 0;
  }
  .goal {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 9px 12px;
    width: 100%;
    padding: 13px var(--page-x) 15px;
    background: none;
    font-size: var(--fs-control);
    text-align: left;
  }
  .goal[aria-current="true"] {
    background: var(--wash);
  }
  .goal:focus-visible {
    outline-offset: -3px;
  }
  .title {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  .late {
    color: var(--error);
  }
  .meter {
    grid-column: 1 / -1;
  }
  .quiet .title {
    color: var(--muted);
    font-weight: 400;
  }
  .quiet .meter {
    --tone: var(--muted);
  }
  .detail .error-banner {
    margin: 16px var(--page-x) 0;
  }
  @media (max-width: 760px) {
    .goal {
      padding-inline: 14px;
    }
    .detail .error-banner {
      margin-inline: 14px;
    }
  }
</style>
