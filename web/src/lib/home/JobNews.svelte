<script lang="ts">
  import Flap from "./Flap.svelte";
  import type { News } from "./things";
  import type { Waiting } from "./waiting.svelte";

  /** News about jobs, a line each: a company answered, or a new job fits. A line turns over when there is something new on it. */
  let { waiting, onopen }: { waiting: Waiting; onopen: (news: News) => void } = $props();
</script>

<ul class="news" aria-label="News about jobs" data-on-art={waiting.news.length ? "" : undefined}>
  {#each waiting.news as line, place (place)}<li class="thing-row"><Flap news={line} onopen={() => onopen(line)} /></li>{/each}
</ul>
