<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { api, type Bootstrap, type ModulesState } from "./api";
  import ModulePicker from "./ModulePicker.svelte";
  import { moduleStore } from "./modulePicker.svelte";
  import { cardSpot, spotlight, tutorialSteps, type AccountState, type Box } from "./onboarding";
  import type { View } from "./workspace";

  const GUIDE = "https://github.com/ZacharySF/kitty/blob/main/docs/GOOGLE_ONBOARDING.md";
  /**
   * The first run, in one small window: sign in or start, what rika! is for (which modules), a restart when that needs
   * one, and the offer of the tour. The tour points at one thing of the window at a time (onboarding.ts); Escape leaves
   * it, and a step whose target is not on screen is passed over. Settings → Accounts opens either again.
   */
  let { workspace, onview, onsidebar }: { workspace: Bootstrap | null; onview: (view: View) => void; onsidebar: (on: boolean) => void } = $props();
  let account = $state<AccountState | null>(null);
  let mode = $state<"welcome" | "tour" | null>(null);
  let step = $state<"account" | "modules" | "restart" | "tour">("account");
  /** The desktop app could not be asked to restart (a plain browser): the window says to. */
  let restartByHand = $state(false);
  let dialog = $state<HTMLDialogElement>();
  let error = $state("");
  let busy = $state(false);
  let ticket = $state("");
  let authorizationUrl = $state("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let mounted = false;
  let originalView: View = "today";

  let view = $state({ width: innerWidth, height: innerHeight });
  let index = $state(0);
  const phone = $derived(view.width <= 760);
  const steps = $derived(tutorialSteps(workspace?.modules.enabled ?? [], phone));
  const current = $derived(steps[Math.min(index, steps.length - 1)]);
  let spot = $state<Box | null>(null);
  let card = $state({ width: 340, height: 180 });
  const at = $derived(cardSpot(spot, card, view));

  $effect(() => {
    if (!dialog) return;
    if (mode && !dialog.open) dialog.showModal();
    else if (!mode && dialog.open) dialog.close();
  });
  // Pages opened behind the tour may autofocus their own fields (WebKit honours that even behind a modal dialog), and
  // swapped-out buttons drop focus to the page; the keyboard stays with the guide while it is open.
  function keepFocus() {
    setTimeout(() => {
      if (!mode || !dialog?.open || dialog.contains(document.activeElement)) return;
      dialog.querySelector<HTMLElement>(".button.primary")?.focus({ preventScroll: true });
    });
  }
  $effect(() => {
    void [mode, step, index];
    void tick().then(keepFocus);
  });

  // The tour ------------------------------------------------------------------
  /** How long a page may take to draw a step's target before the step is passed over. */
  const PATIENCE = 2500;
  let going = 1;
  let brought = false;
  $effect(() => onsidebar(mode === "tour" && !!current.sidebar));
  $effect(() => {
    if (mode !== "tour") return;
    const target = current;
    brought = false;
    untrack(() => {
      if (window.location.hash.slice(1).split("/")[0] !== target.view) onview(target.view);
    });
    void tick().then(() => requestAnimationFrame(aim));
    const missing = setTimeout(() => { if (!spot) pass(); }, PATIENCE);
    return () => clearTimeout(missing);
  });
  function pass() {
    const next = index + going;
    if (next >= steps.length) void finish();
    else if (next >= 0) index = next;
    else going = 1;
  }
  /** Points at the current step's target, brought into sight once if its page has it further down. */
  function aim() {
    if (mode !== "tour") return;
    if (view.width !== innerWidth || view.height !== innerHeight) view = { width: innerWidth, height: innerHeight };
    const target = [...document.querySelectorAll(current.selector)].find((node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
    const scroller = target ? scrollParent(target) : null;
    if (target && !brought) {
      brought = true;
      const box = target.getBoundingClientRect();
      if (scroller && box.bottom > innerHeight) scroller.scrollBy({ top: Math.min(box.top - 90, box.bottom - innerHeight + 24), behavior: "instant" });
    }
    const next = target ? spotlight(target.getBoundingClientRect(), view, scroller?.getBoundingClientRect()) : null;
    if (JSON.stringify(spot) !== JSON.stringify(next)) spot = next;
  }
  function scrollParent(element: Element): Element | null {
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
    }
    return null;
  }
  function move(by: 1 | -1) {
    going = by;
    if (index + by >= steps.length) void finish();
    else index = Math.max(0, index + by);
  }
  function startTour() {
    originalView = (window.location.hash.slice(1).split("/")[0] || "today") as View;
    index = 0;
    going = 1;
    spot = null;
    error = "";
    mode = "tour";
  }

  // The first run ---------------------------------------------------------------
  async function load() {
    try {
      account = await api<AccountState>("/account");
      if (!account.onboarding.welcome_completed) mode = "welcome";
      // The first run's restart lands here: the welcome is done, the tour is still on offer.
      else if (!account.onboarding.tutorial_completed) { step = "tour"; mode = "welcome"; }
    } catch (cause) { error = `Could not load the welcome guide: ${(cause as Error).message}`; }
  }
  onMount(() => {
    mounted = true;
    void load();
    const reopen = (event: Event) => {
      error = "";
      if ((event as CustomEvent).detail === "tutorial") startTour();
      else {
        step = "account";
        mode = "welcome";
        void api<AccountState>("/account").then((value) => (account = value)).catch((cause) => (error = cause.message));
      }
    };
    const app = document.getElementById("app");
    const observer = new MutationObserver(aim);
    if (app) observer.observe(app, { childList: true, subtree: true });
    window.addEventListener("kitty-onboarding", reopen);
    window.addEventListener("resize", aim);
    window.addEventListener("scroll", aim, true);
    // The sidebar slides out to a step that points at it.
    window.addEventListener("transitionend", aim, true);
    document.addEventListener("focusin", keepFocus);
    document.addEventListener("focusout", keepFocus);
    return () => {
      mounted = false;
      clearTimeout(timer);
      if (ticket) void api("/account/google/cancel", { ticket }).catch(() => {});
      observer.disconnect();
      window.removeEventListener("kitty-onboarding", reopen);
      window.removeEventListener("resize", aim);
      window.removeEventListener("scroll", aim, true);
      window.removeEventListener("transitionend", aim, true);
      document.removeEventListener("focusin", keepFocus);
      document.removeEventListener("focusout", keepFocus);
    };
  });
  async function save(body: Record<string, boolean>) {
    account = await api<AccountState>("/account/onboarding", body);
  }
  async function connect() {
    busy = true; error = "";
    try {
      const started = await api<{ ticket: string; url: string }>("/account/google/start", {});
      ticket = started.ticket;
      authorizationUrl = started.url;
      timer = setTimeout(poll, 800);
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  async function poll() {
    const current = ticket;
    if (!current || !mounted) return;
    try {
      const result = await api<{ status: string; error?: string }>("/account/google/poll", { ticket: current });
      if (current !== ticket || !mounted) return;
      if (result.status === "pending") { timer = setTimeout(poll, 1000); return; }
      ticket = ""; authorizationUrl = "";
      if (result.status === "connected") account = await api<AccountState>("/account");
      else error = result.error ?? "Google sign-in could not complete. You can continue locally.";
    } catch (cause) { if (current === ticket && mounted) { ticket = ""; authorizationUrl = ""; error = (cause as Error).message; } }
  }
  async function cancelConnection() {
    clearTimeout(timer);
    const current = ticket;
    ticket = ""; authorizationUrl = "";
    if (current) await api("/account/google/cancel", { ticket: current }).catch(() => {});
  }
  async function continueWelcome() {
    await cancelConnection();
    step = "modules"; error = "";
  }
  /** The picker saved: a changed selection restarts rika! by itself, else on to the tour. */
  async function afterModules(state: ModulesState) {
    error = "";
    if (!state.restart_required) { step = "tour"; return; }
    try {
      await save({ welcome_completed: true });
      restartByHand = false;
      step = "restart";
      restartByHand = !(await moduleStore.restart());
    } catch (cause) { error = (cause as Error).message; }
  }
  async function beginTour() {
    busy = true; error = "";
    try { await save({ welcome_completed: true }); startTour(); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  /** Ends the first run or the tour, wherever it was left. */
  async function finish() {
    if (busy) return;
    busy = true; error = "";
    try {
      await cancelConnection();
      await save({ welcome_completed: true, tutorial_completed: true });
      if (mode === "tour") onview(originalView);
      mode = null;
      window.dispatchEvent(new Event("kitty-account-changed"));
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
</script>

{#if error && !mode}<button type="button" class="button retry" onclick={() => { error = ""; void load(); }}>{error}. Try again</button>{/if}
<dialog bind:this={dialog} class="onboarding" class:tour={mode === "tour"} class:wide={mode === "welcome" && step === "modules"} aria-labelledby="onboarding-title"
  oncancel={(event) => { event.preventDefault(); if (!moduleStore.busy) void finish(); }}>
  {#if mode === "tour"}
    {#if spot}<div class="spotlight" aria-hidden="true" style:left={`${spot.left}px`} style:top={`${spot.top}px`} style:width={`${spot.width}px`} style:height={`${spot.height}px`}></div>{:else}<div class="shade"></div>{/if}
    <section class="tour-card" aria-live="polite" bind:offsetWidth={card.width} bind:offsetHeight={card.height} style:left={`${at.left}px`} style:top={`${at.top}px`}>
      <h2 id="onboarding-title">{current.title}</h2>
      <p>{current.text}</p>
      {#if current.tip}<p class="muted">{current.tip}</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <footer>
        <div class="progress" role="progressbar" aria-label="Tour progress" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1} aria-valuetext={`Step ${index + 1} of ${steps.length}`}>
          {#each steps as item, place (item.id)}<i class:done={place <= index}></i>{/each}
        </div>
        {#if index}<button type="button" class="button" onclick={() => move(-1)}>Back</button>
        {:else}<button type="button" class="button" disabled={busy} onclick={finish}>Skip</button>{/if}
        <button type="button" class="button primary" disabled={busy} onclick={() => move(1)}>{index === steps.length - 1 ? "Done" : "Next"}</button>
      </footer>
    </section>
  {:else if mode}
    <div class="band" aria-hidden="true"></div>
    <div class="body">
      {#if step === "account"}
        <h1 id="onboarding-title">Welcome to rika!</h1>
        {#if account?.identity}
          <p class="muted">Signed in as {account.identity.email}</p>
          <div class="stack"><button type="button" class="button primary" onclick={continueWelcome}>Continue</button></div>
        {:else if ticket}
          <p class="muted" role="status">Finish signing in in your browser.</p>
          <div class="stack">
            <a class="button primary" href={authorizationUrl} target="_blank" rel="noopener noreferrer">Open Google sign-in</a>
            <button type="button" class="button" onclick={cancelConnection}>Cancel</button>
          </div>
        {:else}
          <p class="muted">{#if account?.onboarding.welcome_completed && !account.configured}Google sign-in needs <a href={GUIDE} target="_blank" rel="noopener noreferrer">setting up</a> first.{:else}Your classes, notes and job search in one place, on this computer.{/if}</p>
          <div class="stack">
            <button type="button" class="button primary" onclick={continueWelcome}>Get started</button>
            {#if account?.configured}<button type="button" class="button" disabled={busy} onclick={connect}>{busy ? "Opening…" : "Sign in with Google"}</button>{/if}
          </div>
        {/if}
      {:else if step === "modules"}
        <h1 id="onboarding-title">What will you use rika! for?</h1>
        <ModulePicker question fresh={!account?.onboarding.welcome_completed} onsaved={afterModules} />
      {:else if step === "restart"}
        {#if restartByHand}
          <h1 id="onboarding-title">Restart rika! to finish</h1>
          <div class="stack"><button type="button" class="button primary" onclick={() => (step = "tour")}>Continue</button></div>
        {:else}<h1 id="onboarding-title" role="status">Restarting rika!…</h1>{/if}
      {:else}
        <h1 id="onboarding-title">Take a quick tour?</h1>
        <div class="stack">
          <button type="button" class="button primary" disabled={busy} onclick={beginTour}>Show me around</button>
          <button type="button" class="button" disabled={busy} onclick={finish}>Not now</button>
        </div>
      {/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      {#if step === "account" || step === "modules"}<button type="button" class="text-button skip" disabled={busy || moduleStore.busy} onclick={finish}>Skip setup</button>{/if}
    </div>
  {/if}
</dialog>

<style>
  :global(:root body) dialog.onboarding {
    width: min(400px, calc(100vw - 24px));
    max-width: none;
    padding: 0;
    background: var(--solid-panel);
  }
  :global(:root body) dialog.onboarding.wide {
    width: min(600px, calc(100vw - 24px));
  }
  .band {
    --tone: var(--tile-1);
    --tone-2: var(--tile-5);
  }
  .body {
    display: grid;
    gap: 14px;
    padding: 22px 26px 18px;
  }
  h1,
  h2,
  p {
    margin: 0;
  }
  :global(:root body) .onboarding h1 {
    font-size: 21px;
  }
  p {
    color: var(--ink);
    font-size: var(--fs-subheading);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .stack {
    display: grid;
    gap: 8px;
    margin-top: 6px;
  }
  :global(:root body) .stack .button {
    height: 38px;
  }
  .skip {
    justify-self: center;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  p.muted {
    color: var(--muted);
  }
  p.error {
    color: var(--error);
    font-size: var(--fs-control);
  }
  /* The tour: the page stays as it is, dimmed but for what the card points at. */
  :global(:root body) dialog.onboarding.tour {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    max-height: none;
    margin: 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    overflow: hidden;
  }
  :global(:root body) dialog.onboarding.tour::backdrop {
    background: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .spotlight,
  .shade,
  .tour-card {
    position: fixed;
    transition: left var(--motion-ms, 160ms) ease, top var(--motion-ms, 160ms) ease, width var(--motion-ms, 160ms) ease, height var(--motion-ms, 160ms) ease;
  }
  .spotlight {
    border: 1px solid var(--accent);
    border-radius: var(--r-panel);
    box-shadow: 0 0 0 100vmax color-mix(in srgb, var(--solid-void) 72%, transparent);
    pointer-events: none;
  }
  .shade {
    inset: 0;
    background: color-mix(in srgb, var(--solid-void) 72%, transparent);
  }
  .tour-card {
    display: grid;
    gap: 8px;
    width: min(340px, calc(100vw - 32px));
    padding: 18px;
    border: 1px solid var(--hairline);
    border-radius: min(12px, var(--r-panel));
    background: var(--solid-panel);
  }
  .tour-card p {
    font-size: var(--fs-control);
  }
  footer {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
  }
  .progress {
    display: flex;
    flex: 1;
    gap: 5px;
  }
  .progress i {
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: color-mix(in srgb, var(--ink) 20%, transparent);
  }
  .progress .done {
    background: var(--accent);
  }
  .retry {
    position: fixed;
    bottom: 20px;
    left: 20px;
    z-index: 100;
    background: var(--solid-panel);
  }
</style>
