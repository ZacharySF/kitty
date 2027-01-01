<script lang="ts">
  import { provideWorkspaceContext, type PageHeadParts, type SaveStatus, type WorkspaceTrail } from "./workspaceContext.svelte";
  import type { Bootstrap } from "./api";
  import type { Acts } from "./finding.svelte";
  import { isNoteKind, type NoteKind } from "./notes/place";
  import { BARE, PLAIN, externalViewFor, missingPack, navItem, viewEnabled, type AnyView, type NoteId, type NoteLink, type View } from "./workspace";
  import { activeModules } from "./modules.svelte";
  import Home from "./Home.svelte";
  import PackMissing from "./PackMissing.svelte";
  import PageHead from "./PageHead.svelte";
  import type { Place } from "./places";
  import { rika } from "./rika/session.svelte";
  import Loader from "./Loader.svelte";

  /** One tab's page: the header the app draws for it (PageHead.svelte), then the page itself, which scrolls inside the pane. */
  let { tabId, view, place, active, workspace, revision, acts, epoch, initialJobId, open, onchange, onadd, onview, onopenjob, onitem, ontab, onpanel }: {
    tabId: string;
    view: AnyView;
    /** The place the view belongs to (places.ts); null for Settings. */
    place: Place | null;
    active: boolean;
    workspace: Bootstrap | null;
    revision: number;
    acts: Acts;
    epoch: number;
    initialJobId: number | null;
    /** What this tab shows of Notes (its page, sheet, map …). */
    open: NoteId | null;
    onchange: () => Promise<void>;
    onadd: () => void;
    onview: (next: AnyView) => void;
    onopenjob: (id: number) => void;
    /** Notes shows another thing, or its title changed. */
    onitem: (view: NoteKind, id: number | "class" | null, title: string) => void;
    ontab: (link: NoteLink) => void;
    /** The page's name was pressed, `byKey` or with a pointer: the sidebar comes. */
    onpanel: (byKey: boolean) => void;
  } = $props();
  const trail = $state<WorkspaceTrail>({ section: null, root: null, nodes: [] });
  let status = $state<SaveStatus | null>(null);
  const head = $state<PageHeadParts>({ tabs: null, list: null, menu: [], actions: null });
  let loader = $state<Loader>();
  /** The page's own list at the left, for the sidebar. While the next page's code is on its way, what the last one said stands. */
  let list = $state<"none" | "open" | "folded">("none");
  $effect(() => {
    const now = head.list ? (head.list.folded ? "folded" : "open") : loader ? null : "none";
    // A page that goes and the loader after it change in one update: only what is left at its end counts.
    let gone = false;
    queueMicrotask(() => { if (now && !gone) list = now; });
    return () => { gone = true; };
  });
  /** A place of several pages goes by its own name; one of a single page, by that page's ("Rika", whose place is "Chat"). */
  const title = $derived((place && (place.tabs.length > 1 || place.inside.length) ? place.label : navItem(view, activeModules.views)?.label) ?? "");
  provideWorkspaceContext({
    get id() { return tabId; },
    get active() { return active; },
    head,
    get trail() { return trail; },
    setTrail: (section, nodes, root) => {
      trail.section = section;
      trail.nodes = nodes;
      trail.root = root ?? null;
    },
    clearTrail: (section) => {
      if (section && trail.section !== section) return;
      trail.section = null;
      trail.root = null;
      trail.nodes = [];
    },
    get status() { return status; },
    setStatus: (next) => {
      status = next;
    },
    openTab: (link) => ontab(link),
    callSidebar: (byKey) => onpanel(byKey),
  });

  let home: { askRika: () => void; showModes: () => void } | undefined = $state();
  let find: { handleKey: (event: KeyboardEvent) => boolean } | undefined = $state();
  let pipeline: { handleKey: (event: KeyboardEvent) => boolean; goesRight: () => boolean } | undefined = $state();
  let math: { handleKey: (event: KeyboardEvent) => boolean } | undefined = $state();
  let profile: { hasUnsavedChanges: () => boolean } | undefined = $state();
  let workshop: { hasUnsavedChanges: () => boolean } | undefined = $state();
  let flashcards: { hasUnsavedChanges: () => boolean } | undefined = $state();
  let settings: { hasUnsavedChanges: () => boolean } | undefined = $state();
  let notes: {
    hasUnsavedChanges: () => boolean;
    makeInFull: () => Promise<boolean>;
  } | undefined = $state();

  export function breadcrumbs() { return trail; }
  export function saveStatus() { return status; }
  export function ownList() { return list; }
  export function hasUnsavedChanges(): boolean {
    if (view === "profile") return profile?.hasUnsavedChanges() ?? false;
    if (view === "workshop") return workshop?.hasUnsavedChanges() ?? false;
    if (view === "flashcards") return flashcards?.hasUnsavedChanges() ?? false;
    if (view === "settings") return settings?.hasUnsavedChanges() ?? false;
    if (isNoteKind(view)) return notes?.hasUnsavedChanges() ?? false;
    return false;
  }
  /** Ctrl + Shift + M: home's modes are shown. */
  export function showModes() { home?.showModes(); }
  /** Ctrl + T in full screen in Notes makes another one there; false anywhere else. */
  export async function makeInFull(): Promise<boolean> { return active && (await notes?.makeInFull() ?? false); }
  /** → belongs to what the page shows, and not to its tabs. */
  export function goesRight(): boolean { return view === "pipeline" && (pipeline?.goesRight() ?? false); }
  export async function handleKey(event: KeyboardEvent): Promise<boolean> {
    if (!active) return false;
    // "/" asks Rika, who sleeps on home.
    if (event.key === "/" && view === "today") {
      event.preventDefault();
      home?.askRika();
      return true;
    }
    if (event.key === "]" && head.list?.toggle) {
      event.preventDefault();
      head.list.toggle();
      return true;
    }
    if (view === "pipeline") return pipeline?.handleKey(event) ?? false;
    if (view === "math") return math?.handleKey(event) ?? false;
    if (view === "jobs") return find?.handleKey(event) ?? false;
    return false;
  }
</script>

{#snippet pending()}<Loader bind:this={loader} kind="view" label="rika! is waking up…" />{/snippet}
<!-- Home's words and Cram's panes stand on the backdrop itself. -->
{#if !BARE.includes(view)}
  <PageHead {view} {place} {title} {trail} {status} {head} {onview} {onpanel} counts={{ queue: workspace?.counts?.queued, pipeline: workspace?.counts?.applications }} onrika={view === "rika" ? undefined : () => rika.show()} />
{/if}
<div class="page-body" class:bare={BARE.includes(view) || PLAIN.includes(view)}>
{#key `${isNoteKind(view) ? "notes" : view}:${epoch}:${initialJobId}`}
  {#if !viewEnabled(view, activeModules.enabled, activeModules.views)}
    <!-- Disabled modules never mount or fetch; App redirects such tabs to the atlas. -->
  {:else if externalViewFor(view, activeModules.views)}
    {@const added = externalViewFor(view, activeModules.views)!}
    {#if added.ui === "iframe"}
      {#await import("./ModuleFrame.svelte")}{@render pending()}{:then { default: ModuleFrame }}
        <ModuleFrame view={added} />
      {/await}
    {:else}
      {#await import("./ModuleElement.svelte")}{@render pending()}{:then { default: ModuleElement }}
        <ModuleElement view={added} />
      {/await}
    {/if}
  {:else if missingPack(view as View, activeModules.missing)}
    <!-- The module is on but its pack is not loaded: its routes answer 409; say how to get it. -->
    <PackMissing id={view} label={navItem(view)?.label ?? view} {onview} />
  {:else if view === "today"}
    <Home bind:this={home} {revision} {acts} />
  {:else if view === "brain"}
    {#await import("./BrainPage.svelte")}{@render pending()}{:then { default: BrainPage }}
      <BrainPage {revision} {onview} />
    {/await}
  {:else if view === "goals"}
    {#await import("./goals/Goals.svelte")}{@render pending()}{:then { default: Goals }}
      <Goals {revision} {onview} {onopenjob} />
    {/await}
  {:else if view === "aspire"}
    {#await import("./Aspire.svelte")}{@render pending()}{:then { default: Aspire }}
      <Aspire {revision} />
    {/await}
  {:else if view === "learnharness"}
    {#await import("./LearnHarness.svelte")}{@render pending()}{:then { default: LearnHarness }}
      <LearnHarness />
    {/await}
  {:else if view === "herdr"}
    {#await import("./TerminalView.svelte")}{@render pending()}{:then { default: TerminalView }}
      <TerminalView label="herdr session" />
    {/await}
  {:else if view === "agent-skills"}
    {#await import("./AgentSkillsView.svelte")}{@render pending()}{:then { default: AgentSkillsView }}
      <AgentSkillsView />
    {/await}
  {:else if view === "rika"}
    {#await import("./rika/RikaPage.svelte")}{@render pending()}{:then { default: RikaPage }}
      <RikaPage {onview} />
    {/await}
  {:else if view === "settings"}
    {#await import("./WorkspaceSettings.svelte")}{@render pending()}{:then { default: WorkspaceSettings }}
      <WorkspaceSettings bind:this={settings} demo={workspace?.demo ?? true} {onchange} />
    {/await}
  {:else if view === "calendar"}
    {#await import("./Calendar.svelte")}{@render pending()}{:then { default: Calendar }}
      <Calendar {revision} {active} demo={workspace?.demo ?? true} />
    {/await}
  {:else if isNoteKind(view)}
    {#await import("./notes/NotesPlace.svelte")}{@render pending()}{:then { default: NotesPlace }}
      <NotesPlace bind:this={notes} {view} {open} {revision} demo={workspace?.demo ?? true} {onitem} />
    {/await}
  {:else if view === "study"}
    {#await import("./Cram.svelte")}{@render pending()}{:then { default: Cram }}
      <Cram />
    {/await}
  {:else if view === "math"}
    {#await import("./math/MathView.svelte")}{@render pending()}{:then { default: MathView }}
      <MathView bind:this={math} demo={workspace?.demo ?? true} />
    {/await}
  {:else if view === "flashcards"}
    {#await import("./Flashcards.svelte")}{@render pending()}{:then { default: Flashcards }}
      <Flashcards bind:this={flashcards} {revision} demo={workspace?.demo ?? true} />
    {/await}
  {:else if view === "jobs"}
    {#await import("./jobs/Find.svelte")}{@render pending()}{:then { default: Find }}
      <Find bind:this={find} {workspace} {initialJobId} {onchange} {onadd} {onview} />
    {/await}
  {:else if view === "queue"}
    {#await import("./jobs/Apply.svelte")}{@render pending()}{:then { default: Apply }}
      <Apply {workspace} {onchange} {onview} />
    {/await}
  {:else if view === "pipeline"}
    {#await import("./Pipeline.svelte")}{@render pending()}{:then { default: Pipeline }}
      <Pipeline bind:this={pipeline} demo={workspace?.demo ?? true} {onchange} {onopenjob} />
    {/await}
  {:else if view === "workshop"}
    {#await import("./resume/Resumes.svelte")}{@render pending()}{:then { default: Resumes }}
      <Resumes bind:this={workshop} />
    {/await}
  {:else if view === "sources"}
    {#await import("./Sources.svelte")}{@render pending()}{:then { default: Sources }}
      <Sources demo={workspace?.demo ?? true} />
    {/await}
  {:else if view === "profile"}
    {#await import("./Profile.svelte")}{@render pending()}{:then { default: Profile }}
      <Profile bind:this={profile} onresume={viewEnabled("workshop", activeModules.enabled) ? () => onview("workshop") : undefined} />
    {/await}
  {:else if view === "reports"}
    {#await import("./Reports.svelte")}{@render pending()}{:then { default: Reports }}
      <Reports />
    {/await}
  {:else if view === "questions"}
    {#await import("./Questions.svelte")}{@render pending()}{:then { default: Questions }}
      <Questions demo={workspace?.demo ?? true} />
    {/await}
  {/if}
{/key}
</div>

<style>
  .page-body {
    /* What a page places absolutely (a hidden label too) scrolls with it instead of making the window taller. */
    position: relative;
    flex: 1;
    min-height: 0;
    padding: 20px max(var(--page-x), calc((100% - 1440px) / 2)) 32px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  /* A page that fills the pane (its root carries data-fills-window) gets all of it inside the pane's hairline, and
     scrolls inside itself. */
  .page-body:has(> :global([data-fills-window])) {
    display: grid;
    margin: 0 1px 1px;
    padding: 0;
    overflow: hidden;
    border-radius: 0 0 calc(var(--r-panel) - 1px) calc(var(--r-panel) - 1px);
  }
  .page-body > :global([data-fills-window]) {
    min-width: 0;
    min-height: 0;
  }
  .page-body.bare {
    margin: 0;
    padding: 0;
    border-radius: 0;
  }
  @media (max-width: 760px) {
    .page-body {
      padding: 14px 14px 24px;
    }
  }
</style>
