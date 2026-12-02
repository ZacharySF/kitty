<script lang="ts">
  import type { Snippet } from "svelte";
  import SectionRail from "../SectionRail.svelte";
  import { activeModules } from "../modules.svelte";
  import { startsFolded, type RailItem } from "../sectionRail";
  import { externalViewId, type AnyView } from "../workspace";
  import { careerCounts, refreshCareerCounts } from "./counts.svelte";
  import { careerFocus } from "./focus.svelte";
  import { RAIL_GROUPS, RAIL_MORE, currentPlace, placeCount, type RailPlace } from "./rail";

  /** Career's left rail (Q12 C): every Career page with its live count; the Resume Workshop folds it (Q14 A). */
  let { view, revision = 0, onview, children }: {
    view: AnyView;
    revision?: number;
    onview: (next: AnyView) => void;
    children: Snippet;
  } = $props();

  const counts = $derived(careerCounts.value);
  const item = (place: RailPlace): RailItem => ({ ...place, count: placeCount(place, counts) });
  const groups = $derived(RAIL_GROUPS.map((group) => ({ label: group.label, places: group.places.map(item) })));
  /** The quieter links, then add-on pages that join Career (an add-on's `group: "jobs"`). */
  const more = $derived([
    ...RAIL_MORE.map(item),
    ...activeModules.views.filter((added) => added.group === "jobs")
      .map((added) => ({ key: externalViewId(added), view: externalViewId(added), label: added.label, icon: added.icon })),
  ]);
  const current = $derived(currentPlace(view) ?? (more.some((place) => place.key === view) ? view : null));

  // Each Career page drawn, and each change a page reports, reads the counts once more.
  $effect(() => {
    void view;
    void revision;
    void refreshCareerCounts();
  });

  function select(place: RailItem) {
    const stage = [...RAIL_GROUPS.flatMap((group) => group.places), ...RAIL_MORE].find((known) => known.key === place.key)?.stage;
    if (stage) careerFocus.stage = stage;
    onview(place.view);
  }
</script>

<SectionRail label="Career" {groups} {more} {current} compact={startsFolded(view)} onselect={select}>{@render children()}</SectionRail>
