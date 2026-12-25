<script lang="ts">
  import { onMount } from "svelte";
  import { api, type ExternalView } from "./api";
  import EmptyState from "./EmptyState.svelte";
  import { modulePath } from "./externalModules";
  import Icon from "./Icon.svelte";
  import Loader from "./Loader.svelte";
  import PageActions from "./PageActions.svelte";

  /**
   * An add-on module that runs its own local app, shown in a sandboxed frame that fills the
   * pane (as LearnHarness is). Opening the page checks the app and starts it when it is not
   * running yet.
   */
  let { view }: { view: ExternalView } = $props();
  type Service = { url: string; available: boolean };
  let url = $state("");
  let phase = $state<"checking" | "starting" | "ready" | "failed">("checking");
  let problem = $state("");
  let generation = $state(0);

  /** Only an app on this computer may be framed. */
  function local(address: string) {
    try {
      const parsed = new URL(address);
      return ["http:", "https:"].includes(parsed.protocol) && ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname);
    } catch {
      return false;
    }
  }
  async function open(start = false) {
    problem = "";
    try {
      phase = start ? "starting" : "checking";
      let service = await api<Service>(modulePath(view.module, start ? "start" : ""), start ? {} : undefined);
      if (!service.available && !start) {
        phase = "starting";
        service = await api<Service>(modulePath(view.module, "start"), {});
      }
      if (!service.available) throw new Error("It did not report that it is running.");
      if (!local(service.url)) throw new Error("It gave an address outside this computer, so rika! will not show it.");
      url = service.url;
      generation += 1;
      phase = "ready";
    } catch (cause) {
      phase = "failed";
      problem = `${view.label} could not start: ${cause instanceof Error ? cause.message : "unknown error"}`;
    }
  }
  onMount(() => { void open(); });
</script>

<PageActions>
  {#if phase === "ready"}
    <button type="button" class="icon-button" aria-label="Reconnect" title="Reconnect" onclick={() => open()}><Icon name="refresh" size={16} /></button>
    <a class="icon-button" href={url} target="_blank" rel="noopener noreferrer" aria-label="Open in a new tab" title="Open in a new tab"><Icon name="external" size={16} /></a>
  {/if}
</PageActions>

<section class="module-frame" data-fills-window aria-label={view.label} data-module={view.module}>
  {#if phase === "checking" || phase === "starting"}
    <Loader kind="view" label={`${phase === "checking" ? "Checking" : "Starting"} ${view.label}…`} />
  {:else if phase === "failed"}
    <EmptyState title={`${view.label} is not running`}>
      <p role="alert">{problem}</p>
      {#snippet actions()}<button type="button" class="button primary" onclick={() => open(true)}>Try again</button>{/snippet}
    </EmptyState>
  {:else}
    {#key generation}
      <iframe title={`${view.label} add-on`} src={url} referrerpolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-forms allow-downloads"
        onerror={() => { phase = "failed"; problem = `${view.label} could not start: its page did not load.`; }}></iframe>
    {/key}
  {/if}
</section>

<style>
  .module-frame {
    display: grid;
    place-items: center;
    /* Inside the pane's hairline, which a frame would cover. */
    margin: 0 1px 1px;
    overflow: hidden;
    border-radius: 0 0 var(--r-panel) var(--r-panel);
  }
  iframe {
    width: 100%;
    height: 100%;
    border: 0;
    background: #111;
  }
</style>
