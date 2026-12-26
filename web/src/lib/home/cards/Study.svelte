<script lang="ts">
  import { api } from "../../api";
  import type { CramCourse } from "../../cram/courses";
  import { studyTimer } from "../../studyTimer.svelte";
  import { midnight } from "../../upNext";
  import HomeCard from "../HomeCard.svelte";
  import type { CardProps } from "../cards";

  /** Cram's courses, the nearest exam first: what today still has in each. One press starts a focus. */
  let { card, rows, revision, onview }: CardProps = $props();
  let cram = $state<{ state: "running" | "stopped" | "missing"; courses: CramCourse[] } | null>(null);
  let error = $state("");
  let asked = 0;
  async function load() {
    const turn = ++asked;
    try {
      const answer = await api<NonNullable<typeof cram>>("/cram/courses");
      if (turn === asked) [cram, error] = [answer, ""];
    } catch (cause) { if (turn === asked) error = (cause as Error).message; }
  }
  $effect(() => studyTimer.use());
  $effect(() => {
    void revision;
    void load();
  });

  const timer = $derived(studyTimer.result?.timer);
  const DAY = 86_400_000;
  function about({ left, exam }: CramCourse): string {
    const said = left === null ? [] : [left ? `${left} left` : "Done today"];
    if (exam) {
      const days = Math.round((midnight(exam.at) - midnight(Date.now())) / DAY);
      said.push(`exam ${days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}`);
    }
    return said.join(" · ");
  }
</script>

<svelte:window onfocus={() => void load()} />

<HomeCard {card} note={cram && cram.courses.length > rows ? `${cram.courses.length - rows} more` : ""} {error} onopen={() => onview("study")}>
  {#if cram?.courses.length}
    <ul>{#each cram.courses.slice(0, Math.max(1, rows)) as course (course.id)}<li><a class="name" href={`#study/c/${encodeURIComponent(course.id)}`} title={course.next ? `Next: ${course.next}` : course.subject || undefined}>{course.title}</a><small>{about(course)}</small></li>{/each}</ul>
  {:else if cram}<p class="muted">{cram.state === "running" ? "No courses yet." : cram.state === "stopped" ? "Cram is not running." : "Cram is not on this computer yet."}</p>{/if}
  <div class="foot">
    {#if cram && !cram.courses.length}<button class="button" onclick={() => onview("study")}>Open Study</button>{/if}
    {#if timer?.status === "idle"}<button class="button" disabled={studyTimer.busy || studyTimer.offline} onclick={() => studyTimer.act("start")}>Start focus</button>
    {:else if timer}
      <button class="button" disabled={studyTimer.busy || studyTimer.offline} onclick={() => studyTimer.act(timer.status === "running" ? "pause" : "resume")}>{timer.status === "running" ? "Pause" : "Resume"} · {studyTimer.clock}</button>
    {/if}
  </div>
</HomeCard>

<style>
  a {
    color: var(--ink);
    text-decoration: none;
  }
  a:hover {
    color: var(--accent);
  }
</style>
