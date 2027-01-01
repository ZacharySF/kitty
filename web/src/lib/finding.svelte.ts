import { api } from "./api";
import type { CramCourse } from "./cram/courses";
import { morningBrief } from "./goals/brief.svelte";
import { sought, type HandHit } from "./ink/sought.svelte";
import { launchMath, type MathLaunch } from "./math/launch";
import { activeModules } from "./modules.svelte";
import { shownTitle } from "./notes/place";
import { notifier } from "./notifications.svelte";
import { searchPages } from "./places";
import { rika } from "./rika/session.svelte";
import { voiceEnabled } from "./rika/rika";
import type { OverflowItem } from "./ui/OverflowMenu.svelte";
import { computerIcon, computerPlace, hitDay, hitIcon, hitLabel, hitPaint, hitTarget, markName, nameRank, oneLine, plain, searchGroups, searchPath, type ComputerHit, type Row, type SearchHit, type SearchResult } from "./searchHits";
import { viewEnabled, type AnyView } from "./workspace";

/** What the window does for what is found (App.svelte). */
export type Acts = {
  view: (view: AnyView) => void;
  job: (id: number) => void;
  /** Something of this computer did not open, and why. */
  problem: (why: string) => void;
  newTab: () => void;
  /** Adds a posting; absent when Job applications is off. */
  addJob?: () => void;
  help: () => void;
  /** Reads config.toml again. */
  reload: () => void;
  /** Opens the quick-add flashcard popover; absent when Flashcards is off. */
  newCard?: () => void;
  /** Opens Terminal; absent when its module is off. */
  terminal?: () => void;
  /** Opens the crate of themes. */
  theme: () => void;
  /** What the page in sight can do, when it has no header to offer it in. */
  page: () => readonly OverflowItem[];
};
/** One thing that was found. */
export type Found = Pick<Row, "id" | "label" | "meta" | "icon" | "marks" | "run" | "snippet" | "day" | "paint"> & { spot?: HandHit; where?: string };

const LIMIT = 8;
/** With what this computer has it lists so many rows, but at least a few of its. */
const ROWS = 10, FEW = 3;
/** Nothing waits longer than this for what this computer has, in ms: the first list of it takes a moment. */
const PATIENCE = 600;
/** So long after the last letter it asks, in ms. */
const PAUSE = 160;

/**
 * The app's one search, for whoever asks (Ctrl K, Home's line): pages, your things and the few actions that have no button in
 * sight, then what was written by hand, then programs, files and folders of this computer. Pages, actions, mind maps, Cram's
 * courses and what is on this computer match by name; your other things (notes, documents, tags, classes, calendar,
 * flashcards and jobs) come from the full-text index. Make it while a component initialises; `query` is what is typed there.
 */
export class Finder {
  #query: () => string;
  #acts: () => Acts;
  #found = $state.raw<SearchHit[]>([]);
  /** The pages it was written on by hand, for the words they hold. */
  written = $state.raw<{ words: string; hits: readonly HandHit[] } | null>(null);
  /** What this computer has. */
  #near = $state.raw<ComputerHit[]>([]);
  #maps = $state.raw<{ id: number; title: string }[]>([]);
  #courses = $state.raw<CramCourse[]>([]);
  /** The words everything has answered for. */
  #answered = $state("");
  error = $state("");
  readonly words = $derived.by(() => this.#query().trim());
  readonly #text = $derived(this.words.toLowerCase());
  /** Not everything has answered yet for what is typed. */
  readonly asking = $derived(this.words !== this.#answered);

  readonly #mapsOn = $derived(viewEnabled("schema", activeModules.enabled));
  readonly #actions = $derived.by((): { label: string; meta?: string; icon: string; run: () => void }[] => {
    const acts = this.#acts();
    const math = (kind: MathLaunch) => { launchMath(kind); acts.view("math"); };
    return [
      ...acts.page().flatMap((item) => ("separator" in item || item.disabled ? [] : [{ label: item.label, meta: item.kbd, icon: item.icon ?? "more", run: item.onselect }])),
      ...(acts.addJob ? [{ label: "Add job", icon: "jobs", run: acts.addJob }] : []),
      ...(acts.newCard ? [{ label: "New card", icon: "flashcards", run: acts.newCard }] : []),
      ...(this.#mapsOn ? [{ label: "New mind map", icon: "schema", run: () => openMap("new") }] : []),
      ...(viewEnabled("math", activeModules.enabled) ? [
        { label: "Mental math sprint", icon: "math", run: () => math("sprint") },
        { label: "Next math lesson", icon: "math", run: () => math("lesson") },
      ] : []),
      ...(voiceEnabled(activeModules) ? [{ label: "Brain dump", icon: "voice", run: () => void rika.listen("dump") }] : []),
      // Rika's brief in her conversation, swept first when today has none yet.
      { label: "Morning brief", icon: "goals", run: () => void morningBrief.show() },
      ...(acts.terminal ? [{ label: "Open terminal", icon: "terminal", run: acts.terminal }] : []),
      ...(notifier.unread ? [{ label: "Mark all read", icon: "bell", run: () => notifier.markAllRead() }] : []),
      { label: "New tab", meta: "Ctrl T", icon: "plus", run: acts.newTab },
      { label: "Change theme", meta: "Ctrl Y", icon: "look", run: acts.theme },
      { label: "Keyboard shortcuts", meta: "?", icon: "questions", run: acts.help },
      { label: "Reload config.toml", icon: "sync", run: acts.reload },
    ];
  });
  #named = (group: Row["group"], label: string, rest: Pick<Row, "id" | "meta" | "icon" | "run">): Row => ({ group, label, rank: nameRank(label, this.#text), marks: markName(label, this.#text), ...rest });
  readonly #hits = $derived.by(() => {
    if (!this.#text) return [];
    const { enabled, views } = activeModules, { view } = this.#acts();
    return searchGroups([
      ...searchPages(enabled, views).map((page) => this.#named("Pages", page.label, { id: `page ${page.id}`, meta: page.place === page.label ? "" : page.place, icon: page.icon, run: () => view(page.id) })),
      // Two views of the calendar that its header does not offer.
      ...(viewEnabled("calendar", enabled) ? ["Agenda", "Plan"] : []).map((name) => this.#named("Pages", name, { id: `page ${name}`, meta: "Calendar", icon: "calendar", run: () => { location.hash = `#calendar/${name.toLowerCase()}`; } })),
      ...this.#actions.map((action) => this.#named("Actions", action.label, { id: `action ${action.label}`, meta: action.meta ?? "", icon: action.icon, run: action.run })),
      ...this.#maps.map((map) => this.#named("Your things", map.title, { id: `map ${map.id}`, meta: "Mind map", icon: "schema", run: () => openMap(map.id) })),
      ...this.#courses.map((course) => this.#named("Your things", course.title, { id: `course ${course.id}`, meta: "Course", icon: "study", run: () => { location.hash = `#study/c/${encodeURIComponent(course.id)}`; } })),
      ...this.#found.map((hit): Row => ({
        group: "Your things", id: `${hit.kind} ${hit.id}`, label: plain(hit.title_marks) || hit.title || "Untitled", meta: hitLabel(hit), icon: hitIcon(hit),
        marks: hit.title_marks.length ? hit.title_marks : [[hit.title || "Untitled", false]], run: () => this.#open(hit), day: hitDay(hit), paint: hitPaint(hit),
        // What it says there is worth a line only when its title does not hold the words.
        snippet: hit.title_marks.some(([, hitIt]) => hitIt) ? [] : oneLine(hit.snippet),
      })),
    ], LIMIT);
  });
  /** The page in sight shows it itself. */
  readonly #byHand = $derived((this.written?.hits ?? []).filter((hit) => hit.line !== sought.here).map((hit): Found => {
    const label = shownTitle(hit.title), { words } = this;
    return { id: `hand ${hit.line}`, label, meta: `By hand: ${hit.text}`, icon: "tool-pen", marks: [[label, false]], spot: hit, run: () => sought.open(words, hit) };
  }));
  readonly #onComputer = $derived(this.#near.slice(0, Math.max(FEW, ROWS - this.#hits.reduce((sum, group) => sum + group.rows.length, 0))).map((hit): Found => ({
    id: hit.open, label: hit.name, meta: computerPlace(hit), where: hit.place, marks: markName(hit.name, this.#text), icon: computerIcon(hit),
    run: () => void api("/computer/open", { open: hit.open }).catch((cause: Error) => this.#acts().problem(cause.message)),
  })));
  /** What was found, the group with the best match first. */
  readonly groups = $derived<{ label: string; rows: Found[] }[]>(this.#text
    ? [...this.#hits, { label: "By hand", rows: this.#byHand }, { label: "On this computer", rows: this.#onComputer }].filter((group) => group.rows.length) : []);

  constructor(query: () => string, acts: () => Acts) {
    this.#query = query;
    this.#acts = acts;
    // The modules may be read only after this.
    $effect(() => {
      if (!this.#mapsOn) return;
      void api<{ maps: { id: number; title: string }[] }>("/schema").then((result) => { this.#maps = result.maps; }).catch(() => { /* Maps stay reachable through Notes. */ });
      void api<{ courses: CramCourse[] }>("/cram/courses").then((result) => { this.#courses = result.courses; }).catch(() => { /* Courses stay reachable through Study. */ });
    });
    $effect(() => {
      const wanted = this.words;
      this.error = "";
      if (!wanted) {
        this.#found = [];
        this.written = null;
        this.#near = [];
        this.#answered = "";
        return;
      }
      let cancelled = false;
      const timer = setTimeout(() => {
        const index = api<SearchResult>(searchPath(wanted, LIMIT))
          .then((result) => { if (!cancelled) { this.#found = result.hits; this.written = { words: wanted, hits: result.hand ?? [] }; } })
          .catch((cause) => { if (!cancelled) this.error = (cause as Error).message; });
        const computer = api<{ hits: ComputerHit[] }>(`/computer?q=${encodeURIComponent(wanted.slice(0, 80))}`)
          .then((result) => { if (!cancelled) this.#near = result.hits; }, () => { if (!cancelled) this.#near = []; });
        void Promise.all([index, Promise.race([computer, new Promise((done) => setTimeout(done, PATIENCE))])]).then(() => { if (!cancelled) this.#answered = wanted; });
      }, PAUSE);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    });
  }

  #open(hit: SearchHit) {
    const target = hitTarget(hit), acts = this.#acts();
    if ("job" in target) acts.job(target.job);
    // Asked for again, the open one still comes to the front (a phone may show the list over it).
    else if ("hash" in target) { if (location.hash === target.hash) window.dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = target.hash; }
    else {
      if (target.storage) try { sessionStorage.setItem(...target.storage); } catch { /* The view still opens. */ }
      acts.view(target.view);
    }
  }
}
function openMap(id: number | "new") { location.hash = `#schema/${id}`; }
