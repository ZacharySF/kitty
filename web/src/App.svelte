<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { api, type Bootstrap } from "./lib/api";
  import { ALONE, BARE, PLAIN, isView, moduleOf, navItem, navigation, noteLink, viewEnabled, viewFromHash, type AnyView, type NoteId, type NoteLink, type View } from "./lib/workspace";
  import { isNoteKind, type NoteKind } from "./lib/notes/place";
  import { placeOf, placeSections, stepPlace } from "./lib/places";
  import { activeModules, setActiveModules } from "./lib/modules.svelte";
  import AddJob from "./lib/AddJob.svelte";
  import QuickCapture from "./lib/QuickCapture.svelte";
  import { noteChord } from "./lib/noteChords";
  import { createNotePage } from "./lib/noteClasses";
  import Icon from "./lib/Icon.svelte";
  import KeyboardHelp from "./lib/KeyboardHelp.svelte";
  import NextUp from "./lib/NextUp.svelte";
  import SearchDialog from "./lib/SearchDialog.svelte";
  import type { Acts } from "./lib/finding.svelte";
  import Sidebar from "./lib/Sidebar.svelte";
  import TabOverview from "./lib/TabOverview.svelte";
  import NotificationToasts from "./lib/NotificationToasts.svelte";
  import TimerToasts from "./lib/TimerToasts.svelte";
  import { jobAlerts } from "./lib/jobs/alerts.svelte";
  import { seekJobs, showJobs } from "./lib/jobs/handoff.svelte";
  import { notifier } from "./lib/notifications.svelte";
  import type { Notice } from "./lib/notify";
  import WorkspacePane from "./lib/WorkspacePane.svelte";
  import type { SaveStatus } from "./lib/workspaceContext.svelte";
  import { changePage } from "./lib/pageChange";
  import type { OverflowItem } from "./lib/ui/OverflowMenu.svelte";
  import { focusContext, FULLSCREEN_ATTRIBUTE, installPanelFullscreen, PANEL_FULLSCREEN_EVENT, type PanelFullscreen } from "./lib/panelFullscreen";
  import { isCloseTabShortcut } from "./lib/tabShortcut";
  import Onboarding from "./lib/Onboarding.svelte";
  import ModuleDownload from "./lib/ModuleDownload.svelte";
  import CornerSheet from "./lib/ink/CornerSheet.svelte";
  import { moduleStore } from "./lib/modulePicker.svelte";
  import PairingPrompt from "./lib/PairingPrompt.svelte";
  import EffectsPrompt from "./lib/EffectsPrompt.svelte";
  import BuildEditor from "./lib/BuildEditor.svelte";
  import { buildStore, previewLook, setTheme } from "./lib/build.svelte";
  import Crate from "./lib/themes/Crate.svelte";
  import { getTheme } from "./lib/themes/catalog";
  import { desktop } from "./lib/themes/desktopLook.svelte";
  import { shownThemes } from "./lib/themes/installed";
  import { stage } from "./lib/themes/stage.svelte";
  import PetalDrift from "./lib/PetalDrift.svelte";
  import ThemeLayer from "./lib/themes/ThemeLayer.svelte";
  import QuickCard from "./lib/flashcards/QuickCard.svelte";
  import Rika from "./lib/rika/Rika.svelte";
  import { rika } from "./lib/rika/session.svelte";
  import { setFocusView } from "./lib/rika/focus.svelte";
  import Shown from "./lib/rika/Shown.svelte";
  import { shown as showing } from "./lib/rika/shown.svelte";
  import { isModeChord } from "./lib/home/modes";
  import { goalHash } from "./lib/goals/goals";
  import { bringsAddress } from "./lib/dragged";
  import { still } from "./lib/motion";
  import { firstTime, watchClasses } from "./lib/classes/begin";
  import { pageOf, titleOf, type Meeting } from "./lib/classes/meeting";
  import { standing } from "./lib/classes/page.svelte";
  import { drawn } from "./lib/notes/drawn.svelte";

  type PaneHandle = {
    saveStatus: () => SaveStatus | null;
    ownList: () => "none" | "open" | "folded";
    pageMenu: () => readonly OverflowItem[];
    hasUnsavedChanges: () => boolean;
    showModes: () => void;
    makeInFull: () => Promise<boolean>;
    goesRight: () => boolean;
    handleKey: (event: KeyboardEvent) => Promise<boolean>;
  };
  type WorkspaceTab = {
    id: string;
    view: AnyView;
    epoch: number;
    initialJobId: number | null;
    /** The one thing a Notes tab shows (a page, a sheet, a map …); the tab is named after it. */
    item: { id: NoteId; title: string } | null;
    /** It was opened for the page of a class. */
    class?: true;
    pane?: PaneHandle;
  };
  let nextTab = 1;
  function makeTab(id = `workspace-${++nextTab}`, view: AnyView = "today", item: WorkspaceTab["item"] = null): WorkspaceTab {
    return { id, view, epoch: 0, initialJobId: null, item };
  }
  let tabs = $state<WorkspaceTab[]>([makeTab("workspace-1")]);
  let activeId = $state("workspace-1");
  const activeTab = $derived(tabs.find(tab => tab.id === activeId) ?? tabs[0]);
  const view = $derived(activeTab.view);
  // What Rika is told the owner is looking at (rika/focus.svelte.ts): the view, before its open
  // item reports itself (views' effects run after this pre-effect).
  $effect.pre(() => {
    const next = view;
    untrack(() => setFocusView(next));
  });
  let workspace = $state<Bootstrap | null>(null);
  const enabled = $derived(workspace?.modules.enabled ?? []);
  /** Add-on views active in this process (bootstrap `modules.external.views`). */
  const external = $derived(activeModules.views);
  const applyai = $derived(enabled.includes("applyai"));
  const studyTools = $derived(enabled.includes("workspace"));
  const cards = $derived(enabled.includes("flashcards"));
  const terminal = $derived(enabled.includes("terminal"));
  // The Brain is a place only with its pack's files here.
  const sections = $derived(placeSections(enabled.filter(id => id !== "brain" || !activeModules.missing.includes("brain")), external));
  const place = $derived(placeOf(view, enabled, external));
  const waiting = $derived(rika.pending.length + rika.pendingPlans.length);
  const jobsDue = $derived(notifier.visible.filter(notice => notice.source === "job").length);
  /** What waits for the owner, on the place it is at. */
  const marks = $derived({
    ...(waiting ? { rika: `${waiting} waiting for you` } : {}),
    ...(jobsDue ? { jobs: `${jobsDue} due` } : {}),
  });
  let moduleNotice = $state("");
  /** What a command without a page of its own did. */
  let said = $state("");
  let error = $state("");
  let loading = $state(true);
  let help = $state(false);
  let addJob = $state(false);
  /** The quick-add card popover (Q66), opened by N on Flashcards or Ctrl K "New card". */
  let quickCard = $state<{ deck: number | null } | null>(null);
  let revision = $state(0);
  let sidebar: { call: (byKey: boolean) => Promise<void>; toggle: () => void; close: (back?: boolean) => void } | undefined = $state();
  let searching = $state(false);
  /** The next step's list is open; the first-run tour points at the sidebar. */
  let nextOpen = $state(false), shown = $state(false);
  const tabLabels = $derived(tabs.map(tab => ({
    id: tab.id,
    label: isNoteKind(tab.view) && tab.item ? tab.item.title || "Untitled" : navItem(tab.view, external)?.label ?? "Workspace",
    icon: navItem(tab.view, external)?.icon ?? "atlas",
    status: tab.pane?.saveStatus() ?? null,
  })));

  function mayLeaveEditor(tab = activeTab) {
    return !tab.pane?.hasUnsavedChanges() || window.confirm("You have unsaved edits. Leave and discard them?");
  }
  function route(tab: WorkspaceTab, replace = false) {
    window.history[replace ? "replaceState" : "pushState"]({ workspaceTabId: tab.id }, "", `#${tab.view}${tab.item ? `/${tab.item.id}` : ""}`);
  }
  const focusPage = () => void tick().then(() => document.getElementById("main-content")?.focus({ preventScroll: true }));
  function selectTab(id: string) {
    const target = tabs.find(tab => tab.id === id);
    sidebar?.close();
    if (!target || id === activeId) return;
    panelFullscreen?.exit();
    activeId = id;
    route(target);
  }
  /** Notes shows another thing in `tab`, or what it shows has a new title: the tab's name and its address follow. */
  function showsItem(tab: WorkspaceTab, next: NoteKind, id: number | "class" | null, title: string) {
    const same = tab.view === next && (tab.item?.id ?? null) === id;
    const settled = typeof tab.item?.id !== "number";
    tab.view = next;
    tab.item = id === null ? null : { id, title };
    // Back returns to what was open; an address that named nothing yet is only filled in.
    if (!same && tab.id === activeId) route(tab, settled);
  }
  function newTab(view: AnyView = "today", item: WorkspaceTab["item"] = null) {
    sidebar?.close();
    panelFullscreen?.exit();
    const tab = makeTab(undefined, view, item);
    tabs = [...tabs, tab];
    activeId = tab.id;
    route(tab);
    focusPage();
  }
  function closeTab(id: string) {
    const index = tabs.findIndex(tab => tab.id === id);
    if (index < 0 || !mayLeaveEditor(tabs[index])) return;
    const wasActive = id === activeId;
    if (wasActive) panelFullscreen?.exit();
    tabs = tabs.filter(tab => tab.id !== id);
    if (!tabs.length) tabs = [makeTab()];
    if (!wasActive) return;
    activeId = tabs[Math.min(index, tabs.length - 1)].id;
    route(activeTab, true);
    focusPage();
  }
  const pending = (target: View) => workspace?.modules.configured.some(id => id === moduleOf(target));
  function disabledNotice(target: AnyView) {
    if (!isView(target)) return "That add-on page is not available. Add-on changes apply after you restart rika!.";
    const owner = navigation.find(item => item.id === target);
    const info = workspace?.modules.available.find(item => item.id === owner?.module);
    return `${owner?.label ?? "That page"} needs the ${info?.label ?? owner?.module} module. ${pending(target) ? "It starts after you restart rika!." : "Turn it on in Settings, then restart rika!."}`;
  }
  /** An old link or tab of a page that is off opens Home without a word, unless the page is on its way. */
  const lateNotice = (target: AnyView) => (isView(target) && !pending(target) ? "" : disabledNotice(target));
  function navigate(next: AnyView) {
    if (workspace && !viewEnabled(next, enabled, external)) { moduleNotice = disabledNotice(next); return false; }
    sidebar?.close();
    const within = isNoteKind(next) && isNoteKind(view);
    if (!within && !mayLeaveEditor()) return false;
    panelFullscreen?.exit();
    moduleNotice = "";
    if (within) Object.assign(activeTab, { view: next, item: null });
    else show(activeTab, next);
    route(activeTab);
    void refresh();
    focusPage();
    return true;
  }
  /** What the window does for what is found, in the search and on home. */
  const acts = $derived<Acts>({
    view: navigate, job: openJob, problem: (why) => (said = why), newTab: () => newTab(), help: () => (help = true), reload: () => void reloadConfig(), theme: () => (crate += 1),
    addJob: applyai ? () => (addJob = true) : undefined, newCard: cards ? () => (quickCard = { deck: null }) : undefined, terminal: terminal ? () => navigate("herdr") : undefined,
    page: () => activeTab.pane?.pageMenu() ?? [],
  });
  /** Ctrl + K: the search, over whatever is open. */
  function find() {
    sidebar?.close(true);
    searching = true;
  }
  /** `[`: the page is laid out once, at its new place, and drawn from where it was. */
  async function pin() {
    const page = document.getElementById("main-content")!;
    const before = page.getBoundingClientRect().left;
    sidebar?.toggle();
    await tick();
    const by = before - page.getBoundingClientRect().left;
    if (by && !still()) page.animate([{ translate: `${by}px` }, { translate: "none" }], { duration: 200, easing: "cubic-bezier(.2, .8, .2, 1)" });
  }
  /** Settings on one of its pages (`#settings/<page>`, e.g. `modules`, `look`). */
  function openSettings(page = "") {
    if (navigate("settings") && page) window.history.replaceState(window.history.state, "", `#settings/${page}`);
  }
  function openJob(id: number) { if (applyai && navigate("jobs")) activeTab.initialJobId = id; }
  /** config.toml, edited by hand, without a restart. */
  async function reloadConfig() {
    try {
      await api("/reload", {});
      await refresh();
      said = "config.toml was read again.";
    } catch (cause) { error = (cause as Error).message; }
  }
  function openNotice({ target }: Notice) {
    if (target.kind === "rika") {
      // A Rika alert without a goal is a problem with the GitHub backup.
      if (target.goal_id === null) openSettings("backup");
      else window.location.hash = goalHash(target.goal_id);
    }
    else if (target.kind === "calendar") navigate("calendar");
    else if (target.kind === "jobs") {
      const alert = jobAlerts.seen(target.name);
      if (alert) seekJobs(alert.search, alert.filters);
    }
    else if (target.job_id !== null && applyai) openJob(target.job_id);
    else navigate("pipeline");
  }
  // What he writes by hand on drawing pages is read while the app is left alone (Settings → Rika → Handwriting).
  const reads = $derived(!!workspace && !workspace.demo && viewEnabled("notes", enabled, external));
  $effect(() => {
    if (!reads) return;
    let stop: (() => void) | undefined, gone = false;
    void import("./lib/ink/oldPages").then(({ readOldPages }) => { if (!gone) stop = readOldPages(); });
    return () => { gone = true; stop?.(); };
  });
  // ── From page to page (lib/pageChange.ts) ────────────────────────────────
  /** The word in the sidebar that leads to the next page. */
  let pressed: { word: Element | null; barStays: boolean } | null = null;
  const page = $derived(`${activeId} ${isNoteKind(view) ? "notes" : view}`);
  let pageWas = untrack(() => page), tabWas = untrack(() => activeId), stands = false;
  // The page the window opens on does not come from another one.
  $effect(() => { stands = !!workspace; });
  // Before anything is drawn anew: the old page still stands.
  $effect.pre(() => {
    if (page === pageWas) return;
    pageWas = page;
    untrack(() => {
      const main = document.getElementById("main-content"), old = paneOf(tabWas);
      tabWas = activeId;
      const come = stands && main && old && !leaving ? changePage(main, old, pressed?.word ?? null, pressed?.barStays ?? false) : null;
      if (come) void tick().then(() => { const next = paneOf(activeId); if (next) come(next); });
    });
  });
  // ── Rika shows (lib/rika/shown.svelte.ts) ─────────────────────────────────
  $effect(() => {
    const place = showing.asked;
    if (!place || !workspace || leaving || !rika.looking) return;
    untrack(() => { showing.asked = null; void showPlace(place).catch((cause: Error) => { error = cause.message; }); });
  });
  /** What answers comes up over the page he asked on. Escape leads back to that page as it was; anything else leaves him here. */
  async function showPlace(place: NonNullable<typeof showing.asked>) {
    const { at, lit } = place;
    const link = noteLink(at), next = link?.view ?? viewFromHash(at);
    if (!next || !viewEnabled(next, enabled, external)) return;
    sidebar?.close();
    panelFullscreen?.exit();
    const old = activeId, { dock } = rika, there = link ? tabs.find(tab => tab.view === link.view && tab.item?.id === link.id) : undefined;
    const tab = there ?? makeTab(undefined, next, link ? { id: link.id, title: "" } : null), moves = tab.id !== old;
    const fades = async (id: string) => {
      if (!still()) { leaving = { id, going: true, soon: true }; await new Promise(resolve => setTimeout(resolve, 300)); }
      leaving = null;
    };
    const over = showing.begin(place);
    rika.closeDock();
    if (moves) {
      leaving = { id: old, going: false, soon: true };
      if (!there) tabs = tabs.flatMap(one => one.id === old ? [one, tab] : [one]);
      activeId = tab.id;
      window.history.pushState({ workspaceTabId: tab.id }, "", `#${at}`);
    }
    if (next === "jobs") showJobs(lit.map(name => Number(name.split(" ")[1])));
    if (link) showing.page = { page: link.id as number, lit };
    await tick();
    await showing.light(paneOf(tab.id)!);
    if (moves) await fades(old);
    if (!await over) {
      if (moves && !there) tabs = tabs.filter(one => one.id !== old || one.pane?.hasUnsavedChanges());
      return;
    }
    if (moves) {
      leaving = { id: tab.id, going: false, soon: true };
      activeId = old;
      window.history.back();
      await tick();
      await fades(tab.id);
      if (!there) tabs = tabs.filter(one => one.id !== tab.id);
    }
    rika.dock = dock;
    focusPage();
  }
  // ── A class begins (lib/classes) ─────────────────────────────────────────
  /** The tab that gives way to the page of a class, or `soon` to what Rika shows; for as long as it is seen it lies over that. */
  let leaving = $state<{ id: string; going: boolean; soon?: true } | null>(null);
  const GIVES_WAY = 900, READY = 8000;
  const paneOf = (id: string) => document.getElementById(`workspace-pane-${id}`);
  /** Brings the page of a meeting, alone on the screen, in a tab of its own: Back leads to what was there, as it was left. */
  async function showClass(meeting: Meeting) {
    if (leaving) return;
    const page = pageOf(meeting, await drawn.load())?.id ?? "class";
    // An empty page that still stands from the class before is another one.
    const same = page !== "class" || standing.meeting?.key === meeting.key, there = same ? tabs.find(tab => tab.view === "notes" && tab.item?.id === page) : undefined;
    if (page === "class") standing.meeting = meeting;
    sidebar?.close();
    const old = activeId, tab = there ?? { ...makeTab(undefined, "notes", { id: page, title: titleOf(meeting) }), class: true as const };
    if (tab.id !== old) {
      leaving = { id: old, going: false };
      if (!there) tabs = [...tabs, tab];
      activeId = tab.id;
      route(tab);
    }
    await tick();
    const stage = await seen(() => paneOf(tab.id)?.querySelector<HTMLElement>(".canvas-panel:not([hidden]) canvas[data-ink]")?.closest<HTMLElement>('[data-kitty-panel="page"]'));
    const before = stage && activeId === tab.id ? panelFullscreen?.enter(stage) : null;
    if (leaving) {
      if (!still()) { leaving = { id: old, going: true }; await new Promise(resolve => setTimeout(resolve, GIVES_WAY)); }
      leaving = null;
    }
    if (before) { before.removeAttribute(FULLSCREEN_ATTRIBUTE); window.dispatchEvent(new Event(PANEL_FULLSCREEN_EVENT)); }
    // The page of the class before was in a tab like this one, unless he came from there.
    tabs = tabs.filter(one => !one.class || one.id === activeId || one.id === old || one.pane?.hasUnsavedChanges());
  }
  /** What `find` finds once it is there, or nothing. */
  async function seen<T>(find: () => T | null | undefined): Promise<T | null> {
    for (const until = performance.now() + READY; performance.now() < until;) {
      const found = find();
      if (found) return found;
      await new Promise(requestAnimationFrame);
    }
    return null;
  }
  // Left without a stroke, the page of a class was never there.
  $effect(() => {
    if (leaving || !tabs.some(tab => tab.id !== activeId && tab.item?.id === "class" && !tab.pane?.hasUnsavedChanges())) return;
    untrack(() => { tabs = tabs.filter(tab => tab.id === activeId || tab.item?.id !== "class"); });
  });
  $effect(() => {
    if (!workspace || !viewEnabled("notes", enabled, external) || !viewEnabled("calendar", enabled, external)) return;
    return untrack(() => {
      const byHand = (event: Event) => {
        const { detail: meeting } = event as CustomEvent<Meeting>;
        // He has it: it does not come by itself any more.
        if (Date.parse(meeting.start) - 5 * 60_000 <= Date.now()) void firstTime(meeting).catch(() => { /* It may come once more, then. */ });
        void showClass(meeting).catch((cause: Error) => { error = cause.message; });
      };
      window.addEventListener("kitty:class", byHand);
      const stop = [
        // A phone is no place to write by hand.
        ...(matchMedia("(max-width: 760px)").matches ? [] : [watchClasses({ show: showClass, busy: () => shown || nextOpen || !!activeTab.pane?.hasUnsavedChanges() || !!quickCard || addJob || help })]),
        drawn.watch(),
      ];
      return () => { window.removeEventListener("kitty:class", byHand); for (const end of stop) end(); };
    });
  });
  // Reminder sources the active modules provide, plus Rika's urgent goal matches (always on);
  // polling restarts only when they change.
  const notifySources = $derived(workspace ? `${studyTools}:${applyai}` : "");
  $effect(() => {
    if (!notifySources) return;
    const [calendar, job] = notifySources.split(":").map(value => value === "true");
    return untrack(() => {
      notifier.onopen = openNotice;
      return notifier.start({ calendar, job, rika: true });
    });
  });
  /** Text another page would make a card of: opens Flashcards, then hands it on. */
  function handToCards(event: Event) {
    const { type, detail } = event as CustomEvent;
    if (!cards || view === "flashcards" || detail?.routed || !navigate("flashcards")) return;
    void tick().then(() => window.dispatchEvent(new CustomEvent(type, { detail: { ...detail, routed: true } })));
  }
  function quickAddCard(event: Event) {
    if (cards) quickCard = { deck: (event as CustomEvent<{ deck_id?: number }>).detail?.deck_id || null };
  }

  let bootstrapRequest = 0;
  async function refresh() {
    const request = ++bootstrapRequest;
    error = "";
    try {
      const data = await api<Bootstrap>("/bootstrap");
      if (request !== bootstrapRequest) return;
      setActiveModules(data.modules.enabled, data.modules.external?.views, data.modules.missing);
      workspace = data;
      revision += 1;
    } catch (cause) {
      if (request === bootstrapRequest) error = (cause as Error).message;
    } finally { if (request === bootstrapRequest) loading = false; }
  }
  /** Puts `tab` on `view`, afresh. */
  function show(tab: WorkspaceTab, next: AnyView) {
    tab.view = next;
    tab.initialJobId = null;
    tab.item = null;
    tab.epoch += 1;
  }
  function readRoute() {
    // `#<view>/<detail>` (e.g. `#settings/look`) opens the view; the view reads its detail.
    const hash = window.location.hash.slice(1);
    const link = noteLink(hash);
    let next: AnyView = link?.view ?? viewFromHash(hash) ?? "today";
    let redirected = false;
    if (workspace && !viewEnabled(next, enabled, external)) {
      moduleNotice = lateNotice(next);
      next = "today";
      redirected = true;
    }
    const savedId = window.history.state?.workspaceTabId;
    const target = tabs.find(tab => tab.id === savedId) ?? activeTab;
    // From page to page of Notes the screen stays full.
    if (!(link?.view === "notes" && target === activeTab && target.view === "notes")) panelFullscreen?.exit();
    // What another tab already shows comes forward there, not as a second copy.
    const showing = link && tabs.find(tab => tab.id !== target.id && tab.view === link.view && tab.item?.id === link.id);
    if (showing) { activeId = showing.id; route(showing, true); return; }
    // Notes moves between its own things by itself, saving what was open first.
    if (isNoteKind(next) && isNoteKind(target.view)) target.view = next;
    else if (target.view !== next) {
      if (!mayLeaveEditor(target)) { route(activeTab, true); return; }
      show(target, next);
    }
    if (isNoteKind(next) && !redirected && target.item?.id !== link?.id) target.item = link ? { id: link.id, title: "" } : null;
    activeId = target.id;
    if (redirected) route(target, true);
    // A link followed or typed has no tab yet: Back must find this one. Its address stays, with the part the page reads.
    else if (savedId !== target.id) window.history.replaceState({ ...window.history.state, workspaceTabId: target.id }, "");
    if (!workspace) void refresh();
  }
  // A deep link read before bootstrap may name a view the active modules do not provide.
  $effect(() => {
    if (!workspace) return;
    const blocked = tabs.filter(tab => !viewEnabled(tab.view, enabled, external));
    if (!blocked.length) return;
    untrack(() => {
      for (const tab of blocked) {
        moduleNotice = lateNotice(tab.view);
        show(tab, "today");
        if (tab.id === activeId) route(tab, true);
      }
    });
  });
  let panelFullscreen: PanelFullscreen | undefined;
  // After an update the downloads the older version left are fetched again for this one, behind
  // ModuleDownload's cover, then put to use: the desktop app restarts, a browser tab reloads.
  async function renewPacks() {
    if ((await moduleStore.renew()) && !(await moduleStore.restart())) location.reload();
  }
  onMount(() => {
    readRoute();
    void renewPacks();
    const fullscreen = installPanelFullscreen(window, document);
    panelFullscreen = fullscreen.panels;
    window.addEventListener("kitty-card-text", handToCards);
    window.addEventListener("kitty-quick-card", quickAddCard);
    // The capture phase: an editor or terminal that takes these keys for itself never sees them.
    window.addEventListener("keydown", chords, true);
    return () => {
      fullscreen.dispose();
      window.removeEventListener("kitty-card-text", handToCards);
      window.removeEventListener("kitty-quick-card", quickAddCard);
      window.removeEventListener("keydown", chords, true);
    };
  });

  const modal = () => Boolean(document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'));
  let quickCapture = $state<{ open: () => Promise<void> }>();
  /** Ctrl + N: a new page, opened in Notes. */
  async function newNotePage() {
    if (!workspace || !viewEnabled("notes", enabled, external)) return;
    try {
      window.location.hash = `#notes/${await createNotePage()}`;
    } catch (cause) { error = (cause as Error).message; }
  }
  /** Ctrl + Shift + N: one field over the page, which can float the note in a window of its own. */
  async function quickNote() {
    if (workspace && viewEnabled("quick-notes", enabled, external)) await quickCapture?.open();
  }
  /** Ctrl + Shift + M shows home's modes; home opens first when it is not the page. */
  async function atHome(run: (pane: PaneHandle | undefined) => void) {
    if (view !== "today") {
      if (!navigate("today")) return;
      await tick();
    }
    run(activeTab.pane);
  }
  /** What no page takes would open in place of the app. */
  function refuseDrop(event: DragEvent) {
    if (event.defaultPrevented || !bringsAddress(event)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = "none";
  }
  const crateThemes = $derived(shownThemes(buildStore.build.ui.themes.installed, getTheme(buildStore.build.theme.base).id, desktop.look));
  /** Ctrl + O: every tab as a card to pick from. Ctrl + Y: the looks in their crate, a new one each time. */
  let overview = $state(false);
  let crate = $state(0);
  function stepTab(direction: number) {
    const index = tabs.findIndex(tab => tab.id === activeId);
    selectTab(tabs[(index + direction + tabs.length) % tabs.length].id);
  }
  /** Every Ctrl chord the app owns (workspace.ts lists them). Terminals and open dialogs keep theirs; in a text field
   *  Ctrl + Y stays the field's redo. Ctrl + K is search everywhere, since input methods take Ctrl + Space in fields. */
  function chords(event: KeyboardEvent) {
    const isModal = modal();
    if (isCloseTabShortcut(event, isModal)) return claim(event, () => closeTab(activeId));
    if (!workspace || isModal) return;
    if (isModeChord(event)) return claim(event, () => atHome((pane) => pane?.showModes()));
    const context = focusContext(event.target as HTMLElement | null);
    if (context === "terminal") return;
    const action = noteChord(event, view, { terminal: false, modal: false, mathEnabled: viewEnabled("math", enabled, external) });
    if (action) return claim(event, { search: find, math: () => navigate("math"), "new-note": newNotePage, "quick-note": quickNote }[action]);
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey && ["tab", "pageup", "pagedown"].includes(key))
      return claim(event, () => stepTab(key === "pageup" || (key === "tab" && event.shiftKey) ? -1 : 1), true);
    if (event.shiftKey) return;
    if (key === "o") claim(event, () => (overview = true));
    else if (key === "y" && context !== "text") claim(event, () => (crate += 1));
    // In full screen in Notes Ctrl + T makes another one there instead of a tab.
    else if (key === "t") claim(event, async () => { if (!await activeTab.pane?.makeInFull()) newTab(); });
  }
  function claim(event: KeyboardEvent, run: () => unknown, repeats = false) {
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat && !repeats) return;
    void run();
  }
  /** Focus inside one of these keeps the arrow keys for itself (lists, grids, sliders, canvases, menus, boards). */
  const ARROW_OWNERS = '[role="slider"], [role="radiogroup"], [role="listbox"], [role="grid"], [role="tree"], [role="menu"], [role="menubar"], [role="tablist"], [role="application"], [role="spinbutton"], canvas, svg, select, [contenteditable], [data-pipeline]';
  /** ← / →: the next or previous of the page's own tabs, wrapping; false when it has none. */
  function stepPageTab(direction: number) {
    const bar = [...document.querySelectorAll("#main-content [data-page-tabs]")].find(node => node.getClientRects().length);
    const buttons = [...(bar?.querySelectorAll<HTMLButtonElement>("button") ?? [])].filter(button => !button.disabled);
    if (buttons.length < 2) return false;
    const at = buttons.findIndex(button => button.matches('[aria-current="page"], [aria-pressed="true"]'));
    buttons[at < 0 ? (direction > 0 ? 0 : buttons.length - 1) : (at + direction + buttons.length) % buttons.length].click();
    return true;
  }
  async function keyboard(event: KeyboardEvent) {
    if (event.defaultPrevented || modal()) return;
    const target = event.target as HTMLElement | null;
    const context = focusContext(target);
    if (context === "terminal") return;
    const arrow = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (context === "text") {
      if (event.key === "Escape") { if (panelFullscreen?.active()) panelFullscreen.exit(); else target?.blur(); event.preventDefault(); }
      return;
    }
    // Ctrl + ← / →: the sidebar's places, in its order.
    if (arrow && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      navigate(stepPlace(view, arrow, enabled, external));
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "?") { event.preventDefault(); help = true; return; }
    if (arrow && !event.shiftKey && !target?.closest(ARROW_OWNERS) && !document.querySelector('[role="dialog"], :popover-open') && !(arrow > 0 && activeTab.pane?.goesRight()) && stepPageTab(arrow)) {
      event.preventDefault();
      return;
    }
    const control = target?.closest('button,a,summary,input[type="checkbox"],input[type="radio"],input[type="button"],input[type="submit"]');
    if (control && !control.matches("[data-job-id],[data-pipeline]") && ["Enter", " "].includes(event.key)) return;
    // The page's own keys first: Math's "[" opens its drawer, Jobs' "/" its search.
    const handled = activeTab.pane?.handleKey(event);
    if (event.key !== "/" && event.key !== "[") return;
    event.preventDefault();
    if (await handled) return;
    if (event.key === "/") rika.show();
    else void pin();
  }
</script>

<svelte:window onpopstate={readRoute} onhashchange={readRoute} onkeydown={keyboard} ondragover={refuseDrop} />
<svelte:head><title>{tabLabels.find(tab => tab.id === activeId)?.label} · rika!</title></svelte:head>
<ThemeLayer {view} />
{#if view === "today" && !stage.covered && buildStore.build.ui.appearance.background === "petals"}<PetalDrift />{/if}
<a href="#main-content" class="skip-link">Skip to content</a>
<div class="shell" style:margin-right={buildStore.editorRoom ? `${buildStore.editorRoom}px` : undefined}>
  <Sidebar bind:this={sidebar} {sections} current={view === "settings" ? view : place?.id ?? null} list={activeTab.pane?.ownList() ?? "none"} held={nextOpen || shown} {marks} unread={notifier.unread}
    onplace={(next, inNewTab, word, barStays) => { pressed = { word, barStays }; if (inNewTab) newTab(next); else navigate(next); void tick().then(() => (pressed = null)); }} onsearch={find}>
    {#snippet next()}{#if workspace}<NextUp bind:open={nextOpen} study={studyTools} {revision} onview={navigate} />{/if}{/snippet}
  </Sidebar>
  <main id="main-content" tabindex="-1" class:pane={![...BARE, ...PLAIN].includes(view)} class:alone={ALONE.includes(view)} class:plain={PLAIN.includes(view)}>
    {#if workspace && view !== "settings"}<PairingPrompt />{/if}
    {#if workspace}<EffectsPrompt />{/if}
    {#if workspace?.modules.restart_required && view !== "settings"}<div class="demo-notice" role="status">
        Restart rika! to finish changing your modules.<button class="text-button" onclick={() => openSettings("modules")}>Review</button>
      </div>{/if}
    {#if moduleNotice}<div class="demo-notice" role="status">
        {moduleNotice}{#if view !== "settings"}<button class="text-button" onclick={() => openSettings("modules")}>Open Settings</button>{/if}
        <button class="icon-button" aria-label="Dismiss module message" onclick={() => (moduleNotice = "")}><Icon name="close" size={14} /></button>
      </div>{/if}
    {#if said}<div class="demo-notice" role="status">{said}<button class="icon-button" aria-label="Dismiss" onclick={() => (said = "")}><Icon name="close" size={14} /></button></div>{/if}
    {#if loading && !workspace && !error}<p class="demo-notice" role="status">Loading…</p>{/if}
    {#if error}<div class="error-banner" role="alert">
        {error}<button class="button" onclick={refresh}>Try again</button><button class="icon-button" aria-label="Dismiss workspace message" onclick={() => (error = "")}><Icon name="close" size={14} /></button>
      </div>{/if}
    {#each tabs as tab (tab.id)}
      <div class="view" id={`workspace-pane-${tab.id}`} role="region" aria-label={tabLabels.find(label => label.id === tab.id)?.label} tabindex="-1"
        class:gives-way={leaving?.id === tab.id} class:going={leaving?.id === tab.id && leaving.going} class:soon={leaving?.soon}
        data-kitty-panel="view" data-view={tab.view} hidden={tab.id !== activeId && leaving?.id !== tab.id} inert={tab.id !== activeId}>
        {#if (workspace && viewEnabled(tab.view, enabled, external)) || tab.view === "settings"}
        <WorkspacePane
          bind:this={tab.pane} tabId={tab.id} view={tab.view} place={placeOf(tab.view, enabled, external)}
          active={tab.id === activeId} {workspace} {revision} {acts}
          epoch={tab.epoch} initialJobId={tab.initialJobId} open={tab.item?.id ?? null}
          onchange={refresh}
          onview={next => { if (tab.id === activeId) navigate(next); }}
          onopenjob={id => { if (tab.id === activeId) openJob(id); }}
          onadd={() => { if (tab.id === activeId && applyai) addJob = true; }}
          onitem={(next, id, title) => showsItem(tab, next, id, title)}
          ontab={(link: NoteLink) => newTab(link.view, { id: link.id, title: "" })}
          onpanel={(byKey) => void sidebar?.call(byKey)}
        />
        {/if}
      </div>
    {/each}
  </main>
  {#if workspace}<Rika onpage={view === "rika"} onnavigate={next => { if (isView(next) && next !== view) navigate(next); }} />{/if}
</div>
{#if searching}
  <SearchDialog {acts} tabs={tabLabels.filter(tab => tab.id !== activeId)} onclose={() => (searching = false)} onnotice={openNotice} ontab={selectTab} onclosetab={closeTab} />
{/if}
{#if notifySources}<NotificationToasts onopen={openNotice} onlist={find} />{/if}
{#if studyTools}<TimerToasts />{/if}
{#if overview}
  <TabOverview tabs={tabLabels} {activeId} onclose={() => (overview = false)}
    onselect={(id) => { overview = false; selectTab(id); }} />
{/if}
{#if crate}{#key crate}
  <Crate themes={crateThemes} current={getTheme(buildStore.build.theme.base).id}
    onwear={(id) => previewLook({ ...buildStore.build.theme, base: id })}
    onkeep={(id) => { void setTheme(id as Parameters<typeof setTheme>[0]); previewLook(null); }}
    oncancel={() => previewLook(null)} ongone={() => (crate = 0)} />
{/key}{/if}
{#if buildStore.editorOpen}<BuildEditor onclose={() => (buildStore.editorOpen = false)} />{/if}
{#if workspace}<Onboarding {workspace} onview={next => { if (next !== view) navigate(next); }} onsidebar={(on) => (shown = on)} />{/if}
<QuickCapture bind:this={quickCapture} />
{#if workspace && viewEnabled("notes", enabled, external)}<CornerSheet place={tabLabels.find(tab => tab.id === activeId)?.label ?? "rika!"} />{/if}
{#if help}<KeyboardHelp {enabled} onclose={() => (help = false)} />{/if}
{#if quickCard && cards}<QuickCard deck={quickCard.deck} onclose={() => (quickCard = null)} />{/if}
{#if addJob && applyai}<AddJob
    {workspace}
    onclose={() => (addJob = false)}
    onsaved={async (id) => {
      addJob = false;
      await refresh();
      openJob(id);
    }}
  />{/if}
<ModuleDownload />
<Shown />

<style>
  /* The window: the page and (docked, in a column of her own) Rika, one gap apart; the sidebar in the page's own cell, over
     it or, when it stands beside, in the room the page leaves it. Only what is inside a pane scrolls. */
  .shell {
    display: grid;
    grid-auto-flow: column;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    gap: var(--gap);
    height: 100dvh;
    padding: var(--gap);
    /* The sidebar waits out of sight at the left. */
    overflow: clip;
  }
  main {
    grid-area: 1 / 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  main:focus {
    outline: none;
  }
  /* A page alone goes over the gap around it, to the edges of the window. */
  main.alone {
    margin: calc(-1 * var(--gap));
  }
  /* Such a page with its header, which stands where it does on every other page. */
  main.plain {
    margin: calc(-1 * var(--gap));
    background: var(--solid-void);
  }
  main.plain :global(.page-head) {
    margin: var(--gap) var(--gap) 0;
    border-color: transparent;
  }
  @media (min-width: 761px) {
    :global(.side.beside) + main {
      margin-left: calc(236px + var(--gap));
    }
    :global(.side.beside) + main.plain :global(.page-head) {
      margin-left: 0;
    }
  }
  .view {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
  .view[hidden] {
    display: none;
  }
  .view:focus {
    outline: none;
  }
  /* What was there when a class begins or Rika shows something, over the page that comes until it has gone. */
  main:has(> .gives-way) {
    position: relative;
  }
  .gives-way {
    position: absolute;
    inset: 0;
    z-index: 60;
    background: var(--solid-void);
    pointer-events: none;
  }
  .gives-way.going {
    opacity: 0;
    transition: opacity 900ms ease;
  }
  .gives-way.soon {
    transition-duration: 300ms;
  }
  main > :global(:is(.demo-notice, .error-banner)) {
    flex: none;
    margin: 8px 8px 0;
  }
  @media (max-width: 760px) {
    .shell {
      grid-auto-flow: row;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) auto;
    }
  }
</style>
