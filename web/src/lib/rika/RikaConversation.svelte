<script lang="ts">
  import { tick } from "svelte";
  import BriefItems from "../goals/BriefItems.svelte";
  import { morningBrief } from "../goals/brief.svelte";
  import { activeModules } from "../modules.svelte";
  import { rikaFocus } from "./focus.svelte";
  import ReplyText from "./ReplyText.svelte";
  import RikaActions from "./RikaActions.svelte";
  import RikaConfirm from "./RikaConfirm.svelte";
  import RikaMail from "./RikaMail.svelte";
  import RikaPictures from "./RikaPictures.svelte";
  import RikaPlan from "./RikaPlan.svelte";
  import { conversationBlocks, costLabel, difference, saysOnlyWhatItDid, talkClock, usageReadout, voiceEnabled, type RikaMessage } from "./rika";
  import { themeMotif } from "../themes/motif.svelte";
  import { rika } from "./session.svelte";

  /**
   * What Rika and you said, on her page and in her dock: her words on the pane, yours in a quiet block. Under a reply
   * stands what its turn did, each with Undo. What waits for you is one card: an approval, a plan, a question, replies
   * to send. A brain dump's live transcript runs at the end until Make plan. It scrolls its parent and keeps to the end
   * while you are there. `brief` is the copy in view: Ctrl K "Morning brief" brings it to today's brief.
   */
  let { brief = false }: { brief?: boolean } = $props();
  const SUGGESTIONS = ["Plan my day", "What's due this week?", "What should I study next?"];
  const APPROVAL = { pending: "", approved: "Approved", rejected: "Rejected", expired: "Expired" } as const;
  let root = $state<HTMLElement>();
  const blocks = $derived(conversationBlocks(rika.entries, new Date()));
  const dumping = $derived(rika.listening && rika.voice.mode === "dump");
  const voiceOn = $derived(voiceEnabled(activeModules));
  const today = $derived(morningBrief.brief);
  $effect(() => morningBrief.start());

  const clock = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };
  const about = (message: RikaMessage) =>
    [clock(message.created_at), message.role === "user" ? { voice: "spoken", dump: "brain dump", typed: "" }[message.source ?? "typed"] : usageReadout(message)].filter(Boolean).join(" · ");

  // At the end it stays at the end: a new entry, words still being written, the dock changing size.
  let atEnd = true;
  $effect(() => {
    const scroller = root?.parentElement;
    if (!root || !scroller) return;
    let last = 0;
    const toEnd = () => { if (atEnd) scroller.scrollTop = scroller.scrollHeight; };
    // Only scrolling up leaves the end: more words can arrive between a scroll and its event.
    const scrolled = () => {
      const top = scroller.scrollTop;
      if (scroller.scrollHeight - top - scroller.clientHeight < 24) atEnd = true;
      else if (top < last) atEnd = false;
      last = top;
    };
    const observer = new ResizeObserver(toEnd);
    observer.observe(root);
    observer.observe(scroller);
    scroller.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", scrolled);
    };
  });
  // What you sent, and what now waits for you, comes into sight wherever you had scrolled to.
  const newest = $derived(rika.entries.at(-1));
  const calls = $derived(`${newest?.kind === "message" && newest.role === "user" ? newest.id : ""}:${rika.pending.length}:${rika.pendingPlans.length}:${dumping}`);
  $effect(() => {
    void calls;
    atEnd = true;
    void tick().then(() => { if (atEnd && root?.parentElement) root.parentElement.scrollTop = root.parentElement.scrollHeight; });
  });
  async function earlier() {
    const scroller = root?.parentElement;
    const below = scroller ? scroller.scrollHeight - scroller.scrollTop : 0;
    atEnd = false;
    await rika.loadHistory(true);
    await tick();
    if (scroller) scroller.scrollTop = scroller.scrollHeight - below;
  }
  $effect(() => {
    if (!brief || !morningBrief.open) return;
    morningBrief.open = false;
    atEnd = false;
    void tick().then(() => root?.querySelector("[data-brief]")?.scrollIntoView({ block: "start" }));
  });
  $effect(() => { if (brief && today && !today.seen && rika.message(today.message_id ?? "")) void morningBrief.seen(); });
</script>

<section class="conversation" aria-label="Conversation" bind:this={root}>
  {#if rika.hasMore}<button type="button" class="text-button earlier" onclick={() => void earlier()}>Load earlier</button>{/if}
  {#if !rika.entries.length && !dumping}
    <div class="empty">
      <p>{voiceOn ? "Ask anything. Hold Space to talk." : "Ask anything."}</p>
      {#if !rikaFocus.item}<div role="group" aria-label="Suggestions">
          {#each SUGGESTIONS as suggestion (suggestion)}<button type="button" class="button" disabled={rika.streaming} onclick={() => void rika.send(suggestion)}>{suggestion}</button>{/each}
        </div>{/if}
      {#if themeMotif.module?.figure && themeMotif.module.EmptyArt}
        {@const Figure = themeMotif.module.EmptyArt}
        <span class="figure-art" aria-hidden="true"><Figure /></span>
      {/if}
    </div>
  {/if}
  <ol>
    {#each blocks as block (block.key)}
      <li data-entry={block.kind}>
        {#if block.kind === "day"}<h3 class="day">{block.label}</h3>
        {:else if block.kind === "message"}
          {@const message = block.message}
          {#if message.role === "user"}
            {#if message.images?.length}<div class="sent"><RikaPictures pictures={message.images} /></div>{/if}
            {#if message.text}<p class="you" class:dump={message.source === "dump"} title={about(message)}>{message.text}</p>{/if}
          {:else if today && message.model === "brief" && String(message.id) === String(today.message_id)}
            <div class="brief" data-brief>
              <p title={about(message)}>{message.text.split("\n")[0]}</p>
              {#if today.items.length}<BriefItems items={today.items} />{/if}
              {#each today.notes as note, index (index)}<p class="note">{note}</p>{/each}
            </div>
          {:else if !message.text && message.status !== "failed"}<p class="said note">Thinking…</p>
          {:else if !saysOnlyWhatItDid(message, block.actions)}<p class="said" title={about(message)}><ReplyText text={message.text} /></p>{/if}
          {#if message.status === "failed"}<p class="failed">This reply did not finish.</p>{/if}
          {#if block.actions.length}<RikaActions actions={block.actions} title={saysOnlyWhatItDid(message, block.actions) ? about(message) : undefined} />{/if}
        {:else if block.kind === "actions"}<RikaActions actions={block.actions} />
        {:else if block.kind === "mail"}<RikaMail drafts={block.drafts} />
        {:else if block.kind === "plan"}
          {#if block.plan.plan_kind === "confirm" || block.plan.plan_kind === "checkin"}<RikaConfirm plan={block.plan} />{:else}<RikaPlan plan={block.plan} />{/if}
        {:else}
          {@const approval = block.approval}
          {@const lines = difference(approval)}
          {#if (approval.status ?? "pending") === "pending"}
            <article class="rika-ask" aria-label={approval.summary}>
              <header><h3>{approval.summary}</h3></header>
              {#if approval.detail || costLabel(approval.cost_usd)}<div class="detail">
                  {#if lines}<pre>{#each lines as line, index (index)}<span class={line.kind}>{line.text}{"\n"}</span>{/each}</pre>
                  {:else if approval.detail}<p>{approval.detail}</p>{/if}
                  {#if costLabel(approval.cost_usd)}<p>Estimated cost {costLabel(approval.cost_usd)}</p>{/if}
                </div>{/if}
              <footer>
                <button type="button" class="button" onclick={() => void rika.decide(approval.id, "reject")}>Reject</button>
                <button type="button" class="button primary" onclick={() => void rika.decide(approval.id, "approve")}>Approve</button>
              </footer>
            </article>
          {:else}
            <article class="rika-settled" aria-label={approval.summary}><span>{approval.summary}</span><span>{APPROVAL[approval.status ?? "pending"]}</span></article>
          {/if}
        {/if}
      </li>
    {/each}
  </ol>
  {#if dumping}
    <section class="rika-ask transcript" aria-label="Brain dump transcript" aria-live="polite">
      <header><h3>Brain dump</h3><span class="state">{rika.voice.phase === "finishing" ? "Finishing" : rika.voice.phase === "listening" ? "Listening" : "Starting"}</span></header>
      <ol>
        {#each rika.voice.segments as segment, index (index)}
          <li><time>{talkClock(segment.start)}</time><span>{segment.text}</span></li>
        {/each}
        {#if rika.voice.partial}<li class="now"><time>{talkClock(rika.voice.segments.at(-1)?.end ?? 0)}</time><span>{rika.voice.partial}</span></li>{/if}
      </ol>
      <footer>
        <button type="button" class="button" onclick={() => rika.cancel()}>Cancel</button>
        <button type="button" class="button primary" disabled={rika.voice.phase === "finishing"} onclick={() => rika.finish()}>Make plan</button>
      </footer>
    </section>
  {/if}
  {#if rika.error}<p class="failed" role="alert">{rika.error}</p>{/if}
</section>

<style>
  .conversation {
    display: grid;
    gap: 22px;
    min-width: 0;
  }
  .conversation > * {
    min-width: 0;
  }
  .earlier {
    justify-self: center;
    color: var(--muted);
  }
  ol {
    display: grid;
    gap: 22px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  ol:empty {
    display: none;
  }
  li {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .day {
    margin: 0;
    color: var(--subtle);
    font: 500 var(--fs-label) / 1.4 var(--font-ui);
    text-align: center;
  }
  p {
    margin: 0;
    color: var(--ink);
    font-size: var(--fs-subheading);
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  /* Both keep the line breaks they were written with. */
  .you,
  .said {
    white-space: pre-wrap;
  }
  .sent {
    justify-self: end;
    max-width: 82%;
  }
  .sent > :global(ul) {
    justify-content: flex-end;
  }
  .you {
    justify-self: end;
    max-width: min(82%, 34rem);
    padding: 8px 13px;
    border-radius: min(12px, var(--r-panel));
    background: var(--wash);
  }
  /* A dump's whole transcript is in its note; the conversation shows its start. */
  .you.dump {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
  }
  .brief {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .conversation :is(.note, .empty p) {
    color: var(--muted);
  }
  .brief .note {
    font-size: var(--fs-control);
  }
  .conversation .failed {
    color: var(--error);
    font-size: var(--fs-control);
  }
  .empty {
    display: grid;
    justify-items: center;
    gap: 14px;
    padding-block: 9vh 4vh;
    text-align: center;
  }
  /* In the middle of the page, well below what can be pressed. */
  .figure-art {
    margin-top: calc(18.7vh - 14px);
  }
  .empty div {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
  }
  .detail {
    display: grid;
    gap: 2px;
    margin-top: -6px;
    padding: 0 14px 12px;
  }
  .detail p {
    color: var(--muted);
    font-size: var(--fs-control);
    line-height: 1.5;
    white-space: pre-wrap;
  }
  /* What a file loses and gains, whole: it is what Approve says yes to. */
  .detail pre {
    max-height: 46vh;
    margin: 0;
    overflow: auto;
    color: var(--muted);
    font: var(--fs-label) / 1.6 var(--font-code);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .detail .added {
    color: var(--success);
  }
  .detail .removed {
    color: var(--error);
  }
  .transcript ol {
    gap: 6px;
    padding: 0 14px 12px;
  }
  .transcript li {
    grid-template-columns: 40px minmax(0, 1fr);
    gap: 8px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .transcript li.now {
    color: var(--ink);
  }
  time {
    color: var(--subtle);
    font-variant-numeric: tabular-nums;
  }
</style>
