<script lang="ts">
  import { dateAt } from "../calendar/dates";
  import type { QuickPlan } from "../calendar/quickAdd";
  import { fade } from "../dither";
  import { timeWord } from "./things";

  /** What was just put into the calendar, as the field of dots it is there; pressed, the calendar opens on its day. */
  let { plan, onopen }: { plan: QuickPlan; onopen: () => void } = $props();
  const WIDE = 300, HIGH = 168;
  const day = $derived(dateAt(plan.day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).replace(",", ""));
  /** The dots are in the ink of the page, its words in the ground. */
  let ink = $state("");
  const read = (node: HTMLElement) => { ink = getComputedStyle(node).color; };
</script>

<div class="placed" data-on-art use:read>
  <span>{day}</span>
  <button type="button" title="Undo · Ctrl Z" style:width={`${WIDE}px`} style:height={`${HIGH}px`} style:background={ink && fade(HIGH, HIGH / 4, ink).css} onclick={onopen}><b>{plan.title}</b>{#if plan.start !== null}<time>{timeWord(plan.start)}</time>{/if}</button>
</div>

<style>
  .placed {
    position: relative;
    width: max-content;
    margin-top: -30px;
    color: var(--ink);
    animation: come 900ms ease;
  }
  .placed > span {
    display: block;
    margin-bottom: 10px;
    color: var(--muted);
    font-size: 15px;
    line-height: 20px;
  }
  button {
    display: flex;
    justify-content: space-between;
    gap: 14px;
    align-items: flex-start;
    max-width: 100%;
    padding: 10px 14px;
    border-radius: 0;
    color: var(--solid-void);
    font: 400 17px / 22px var(--font-ui);
    text-align: left;
  }
  b {
    display: -webkit-box;
    overflow: hidden;
    font-weight: 400;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
    line-clamp: 1;
  }
  time {
    font-size: 15px;
    line-height: 22px;
  }
  @keyframes come {
    from { opacity: 0; }
  }
</style>
