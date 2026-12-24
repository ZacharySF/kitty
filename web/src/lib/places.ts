import { externalViewId, navItem, viewEnabled, type AnyView, type Externals, type NavItem, type View } from "./workspace.ts";

/**
 * The app's one navigation: the sidebar's short list of places. A place holds the pages that show
 * the same kind of thing: `tabs` stand in its page header, `more` (the rarely opened ones) in that
 * header's ⋯ menu, and `inside` are pages the place opens itself (Notes' one list of everything
 * written). Every view but Settings (the sidebar's head) belongs to exactly one place, so a new
 * page needs a line here and nowhere else.
 */
export type PlaceTab = { view: AnyView; label: string };
export type Place = { id: string; label: string; icon: string; tabs: PlaceTab[]; more: PlaceTab[]; inside: AnyView[] };
export type PlaceSection = { label: string; places: Place[] };

type Definition = { id: string; label: string; icon: string; tabs: [View, string][]; more?: [View, string][]; inside?: View[] };
const SECTIONS: readonly { label: string; group: string; places: readonly Definition[] }[] = [
  {
    label: "", group: "plan",
    places: [
      { id: "home", label: "Home", icon: "today", tabs: [["today", "Home"]] },
      { id: "calendar", label: "Calendar", icon: "calendar", tabs: [["calendar", "Calendar"]] },
      { id: "goals", label: "Goals", icon: "goals", tabs: [["goals", "List"], ["aspire", "Aspire"]] },
    ],
  },
  {
    label: "Study", group: "study",
    places: [
      { id: "study", label: "Study", icon: "study", tabs: [["study", "Study"]], more: [["learnharness", "LearnHarness"]] },
      { id: "notes", label: "Notes", icon: "notes", tabs: [["notes", "Notes"]], inside: ["quick-notes", "sheets", "schema", "documents"] },
      { id: "flashcards", label: "Flashcards", icon: "flashcards", tabs: [["flashcards", "Flashcards"]] },
      { id: "math", label: "Math", icon: "math", tabs: [["math", "Math"]] },
    ],
  },
  {
    label: "Career", group: "jobs",
    places: [
      { id: "jobs", label: "Jobs", icon: "jobs", tabs: [["jobs", "Find"], ["queue", "Apply"], ["pipeline", "Track"]],
        more: [["profile", "Your details"], ["questions", "Form answers"], ["sources", "Job sources"], ["reports", "Reports"]] },
      { id: "resumes", label: "Resumes", icon: "resumes", tabs: [["workshop", "Workshop"], ["resumes", "Files"]] },
    ],
  },
  {
    label: "Rika", group: "settings",
    places: [
      { id: "rika", label: "Chat", icon: "actor-rika", tabs: [["rika", "Chat"]] },
      { id: "brain", label: "Brain", icon: "brain", tabs: [["brain", "Brain"]] },
      { id: "terminal", label: "Terminal", icon: "terminal", tabs: [["herdr", "herdr"], ["tern", "Tern"], ["agent-skills", "Skills"]] },
    ],
  },
];

/** Places that work together, by id: the lines between them on the Brain's 2D map. */
export const PLACE_LINKS: readonly [string, string][] = [
  ["calendar", "goals"], ["calendar", "study"], ["calendar", "jobs"], ["goals", "study"], ["goals", "jobs"],
  ["study", "notes"], ["study", "flashcards"], ["study", "math"], ["notes", "flashcards"], ["math", "flashcards"],
  ["notes", "jobs"], ["jobs", "resumes"], ["notes", "resumes"],
  ["rika", "terminal"], ["rika", "goals"], ["rika", "notes"], ["rika", "jobs"],
];

type Enabled = readonly string[];
const enabledTabs = (tabs: readonly [View, string][] | undefined, enabled: Enabled): PlaceTab[] =>
  (tabs ?? []).filter(([view]) => viewEnabled(view, enabled)).map(([view, label]) => ({ view, label }));

/** An add-on's page is a place of its own, in the section its `group` names. */
function addOn(view: Externals[number]): Place {
  const id = externalViewId(view);
  const item = navItem(id, [view])!;
  return { id, label: item.label, icon: item.icon, tabs: [{ view: id, label: item.label }], more: [], inside: [] };
}

/** The sidebar: sections of places whose module is on, add-ons at each section's end (`first` ones lead it). */
export function placeSections(enabled: Enabled, external: Externals = []): PlaceSection[] {
  return SECTIONS.map(({ label, group, places }) => {
    const added = external.filter((view) => view.group === group);
    return {
      label,
      places: [
        ...added.filter((view) => view.first).map(addOn),
        ...places
          .map(({ id, label, icon, tabs, more, inside }) => ({ id, label, icon, tabs: enabledTabs(tabs, enabled), more: enabledTabs(more, enabled), inside: (inside ?? []).filter((view) => viewEnabled(view, enabled)) }))
          .filter((place) => place.tabs.length),
        ...added.filter((view) => !view.first).map(addOn),
      ],
    };
  }).filter((section) => section.places.length);
}

/** Every page of a place. */
export const pagesOf = (place: Place): AnyView[] => [...place.tabs.map((tab) => tab.view), ...place.more.map((tab) => tab.view), ...place.inside];
const holds = (place: Place, view: string) => pagesOf(place).some((item) => item === view);

/** The place a view belongs to; null for Settings, and for a page whose module is off. */
export function placeOf(view: string, enabled: Enabled, external: Externals = []): Place | null {
  for (const section of placeSections(enabled, external)) for (const place of section.places) if (holds(place, view)) return place;
  return null;
}

/** Where pressing a place goes: its first page. */
export const landing = (place: Place): AnyView => place.tabs[0].view;

/** Ctrl + ← / →: the place before or after the current view's, in the sidebar's order, wrapping. */
export function stepPlace(view: string, direction: 1 | -1, enabled: Enabled, external: Externals = []): AnyView {
  const places = placeSections(enabled, external).flatMap((section) => section.places);
  const at = places.findIndex((place) => holds(place, view));
  if (at < 0) return landing(places[direction > 0 ? 0 : places.length - 1]);
  return landing(places[(at + direction + places.length) % places.length]);
}

/** Every page by its full name, for search, with where it stands: its place, or the section of a place that is one page. */
export function searchPages(enabled: Enabled, external: Externals = []): (NavItem & { place: string })[] {
  const pages = placeSections(enabled, external).flatMap((section) => section.places.flatMap((place) => {
    const all = pagesOf(place);
    return all.map((view) => ({ ...navItem(view, external)!, place: all.length > 1 ? place.label : section.label }));
  }));
  return [...pages, { ...navItem("settings")!, place: "" }];
}
