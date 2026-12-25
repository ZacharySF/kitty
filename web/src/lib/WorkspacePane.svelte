<script lang="ts">
  import { provideWorkspaceContext, type PageHeadParts, type SaveStatus, type WorkspaceTrail } from "./workspaceContext.svelte";
  import type { Bootstrap } from "./api";
  import { isNoteKind, type NoteKind } from "./notes/place";
  import { externalViewFor, missingPack, navItem, viewEnabled, type AnyView, type NoteLink, type View } from "./workspace";
  import { activeModules } from "./modules.svelte";
  import Home from "./Home.svelte";
  import PackMissing from "./PackMissing.svelte";
  import PageHead from "./PageHead.svelte";
  import type { Place } from "./places";
  import { rika } from "./rika/session.svelte";
  import Loader from "./Loader.svelte";

  /** One tab's page: the header the app draws for it (PageHead.svelte), then the page itself, which scrolls inside the pane. */
  let { tabId, view, place, active, workspace, revision, epoch, initialJobId, open, onchange, onadd, onview, onopenjob, onitem, ontab }: {
    tabId: string;
    view: AnyView;
    /** The place the view belongs to (places.ts); null for Settings. */
    place: Place | null;
    active: boolean;
    workspace: Bootstrap | null;
    revision: number;
    epoch: number;
    initialJobId: number | null;
    /** What this tab shows of Notes (its page, sheet, map …). */
    open: number | "new" | null;
    onchange: () => Promise<void>;
    onadd: () => void;
    onview: (next: AnyView) => void;
    onopenjob: (id: number) => void;
    /** Notes shows another thing, or its title changed. */
    onitem: (view: NoteKind, id: number | null, title: string) => void;
    ontab: (link: NoteLink) => void;
  } = $props();
  const trail = $state<WorkspaceTrail>({ section: null, root: null, nodes: [] });
  let status = $state<SaveStatus | null>(null);
  const head = $state<PageHeadParts>({ tabs: null, menu: [], actions: null });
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
  });

  let home: { focusSearch: () => void; edit: () => void } | undefined = $state();
  let find: { handleKey: (event: KeyboardEvent) => boolean } | undefined = $state();
  let pipeline: { handleKey: (event: KeyboardEvent) => Promise<boolean> } | undefined = $state();
  let study: { handleKey: (event: KeyboardEvent) => Promise<boolean> } | undefined = $state();
  let math: { handleKey: (event: KeyboardEvent) => boolean } | undefined = $state();
  let profile: { hasUnsavedChanges: () => boolean } | undefined = $state();
  let workshop: { hasUnsavedChanges: () => boolean } | undefined = $state();
  let flashcards: { hasUnsavedChanges: () => boolean } | undefined = $state();
  let settings: { hasUnsavedChanges: () => boolean } | undefined = $state();
  let notes: {
    hasUnsavedChanges: () => boolean;
    isCanvasFullscreen: () => boolean;
    newCanvasPage: () => Promise<void>;
  } | undefined = $state();

  export function breadcrumbs() { return trail; }
  export function saveStatus() { return status; }
  export function hasUnsavedChanges(): boolean {
    if (view === "profile") return profile?.hasUnsavedChanges() ?? false;
    if (view === "workshop") return workshop?.hasUnsavedChanges() ?? false;
    if (view === "flashcards") return flashcards?.hasUnsavedChanges() ?? false;
    if (view === "settings") return settings?.hasUnsavedChanges() ?? false;
    if (isNoteKind(view)) return notes?.hasUnsavedChanges() ?? false;
    return false;
  }
  /** Ctrl + Shift + Space: home's cards can be moved, hidden and added. */
  export function editHome() { home?.edit(); }
  export async function createCanvasPage(): Promise<boolean> {
    if (!active || !notes?.isCanvasFullscreen()) return false;
    await notes.newCanvasPage();
    return true;
  }
  export async function handleKey(event: KeyboardEvent): Promise<boolean> {
    if (!active) return false;
    // "/" asks Rika, whose field is home's own.
    if (event.key === "/" && view === "today") {
      event.preventDefault();
      home?.focusSearch();
      return true;
    }
    if (view === "pipeline") return await pipeline?.handleKey(event) ?? false;
    if (view === "study") return await study?.handleKey(event) ?? false;
    if (view === "math") return math?.handleKey(event) ?? false;
    if (view === "jobs") return find?.handleKey(event) ?? false;
    return false;
  }
</script>

{#snippet pending()}<Loader kind="view" label="rika! is waking up…" />{/snippet}
<!-- Home is its own page: no header, its cards on the backdrop. -->
{#if view !== "today"}
  <PageHead {view} {place} {title} {trail} {status} {head} {onview} counts={{ queue: workspace?.counts?.queued, pipeline: workspace?.counts?.applications }} onrika={view === "rika" ? undefined : () => rika.show()} />
{/if}
<div class="page-body" class:home={view === "today"}>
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
    <Home bind:this={home} {revision} {onview} {onopenjob} />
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
  {:else if view === "tern"}
    {#await import("./TernView.svelte")}{@render pending()}{:then { default: TernView }}
      <TernView />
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
    {#await import("./Study.svelte")}{@render pending()}{:then { default: Study }}
      <Study bind:this={study} {revision} />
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
    {#await import("./ResumeWorkshop.svelte")}{@render pending()}{:then { default: ResumeWorkshop }}
      <ResumeWorkshop bind:this={workshop} {onview} />
    {/await}
  {:else if view === "resumes"}
    {#await import("./Library.svelte")}{@render pending()}{:then { default: Library }}
      <Library demo={workspace?.demo ?? true} {onopenjob} />
    {/await}
  {:else if view === "sources"}
    {#await import("./Sources.svelte")}{@render pending()}{:then { default: Sources }}
      <Sources demo={workspace?.demo ?? true} />
    {/await}
  {:else if view === "profile"}
    {#await import("./Profile.svelte")}{@render pending()}{:then { default: Profile }}
      <Profile bind:this={profile} onresume={() => onview("resumes")} />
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
  .page-body.home {
    padding: 0;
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
  @media (max-width: 760px) {
    .page-body {
      padding: 14px 14px 24px;
    }
  }
</style>
