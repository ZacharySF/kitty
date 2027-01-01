<script lang="ts" module>
  /** Settings' pages, deep-linked as `#settings/<page>`. */
  export const SETTINGS_PAGES = ["look", "modules", "notifications", "rika", "accounts", "keys", "devices", "agents", "backup", "advanced"] as const;
  export type SettingsPage = (typeof SETTINGS_PAGES)[number];
  /** Old links to a page that is now part of another. */
  const MOVED: Record<string, SettingsPage> = {
    appearance: "look", "quiet-hours": "notifications", account: "accounts", "apply-accounts": "accounts", "connected-apps": "devices",
    "rika-routing": "rika", "rika-email": "rika", "rika-memory": "rika", desktop: "advanced", build: "advanced", tags: "advanced", graphs: "advanced",
  };
  /** The page a hash names: `undefined` when the hash is another view, `null` for bare `#settings`. */
  export function settingsPage(hash: string): SettingsPage | null | undefined {
    const [view, slug = ""] = hash.slice(1).split("/");
    if (view !== "settings") return undefined;
    return SETTINGS_PAGES.find((page) => page === slug) ?? (Object.hasOwn(MOVED, slug) ? MOVED[slug] : null);
  }
</script>

<script lang="ts">
  import { onMount, untrack, type Snippet } from "svelte";
  import type { ModulesState } from "./api";
  import AccountSettings from "./AccountSettings.svelte";
  import AgentSettings from "./agents/AgentSettings.svelte";
  import ApplyAccounts from "./ApplyAccounts.svelte";
  import BackupSettings from "./BackupSettings.svelte";
  import ClassSettings from "./ClassSettings.svelte";
  import BuildSettings from "./BuildSettings.svelte";
  import ConnectedApps from "./ConnectedApps.svelte";
  import DesktopSettings from "./DesktopSettings.svelte";
  import Devices from "./Devices.svelte";
  import ExternalModules from "./ExternalModules.svelte";
  import Keys from "./Keys.svelte";
  import LookSettings from "./LookSettings.svelte";
  import ModulePicker from "./ModulePicker.svelte";
  import { moduleStore } from "./modulePicker.svelte";
  import { activeModules } from "./modules.svelte";
  import { focusContext } from "./panelFullscreen";
  import PhoneSettings from "./PhoneSettings.svelte";
  import QuietHours from "./QuietHours.svelte";
  import RikaCustomise from "./rika/RikaCustomise.svelte";
  import RikaModelSettings from "./rika/RikaModelSettings.svelte";
  import RikaVoiceSettings from "./rika/RikaVoiceSettings.svelte";
  import EmailSettings from "./rika/settings/EmailSettings.svelte";
  import ReachSettings from "./rika/settings/ReachSettings.svelte";
  import RoutingMemory from "./rika/settings/RoutingMemory.svelte";
  import Act from "./settings/Act.svelte";
  import { forget, takeBack, walk } from "./settings/page";
  import { provideFolds } from "./settings/row";
  import Row from "./settings/Row.svelte";
  import "./settingsRows.css";
  import TagSettings from "./TagSettings.svelte";
  import { usePageList, useWorkspaceContext } from "./workspaceContext.svelte";

  /** Settings: the names of its pages on the left, the one open beside them, all of it in words (settings/Word.svelte). A change
   *  counts at once, and Ctrl Z takes the last one back. */
  let { demo, onchange }: { demo: boolean; onchange: () => Promise<void> } = $props();
  const pane = useWorkspaceContext();
  usePageList(() => ({ label: "settings" }));
  const applyai = $derived(activeModules.enabled.includes("applyai"));
  const workspace = $derived(activeModules.enabled.includes("workspace"));
  const LABELS: Record<SettingsPage, string> = {
    look: "Look", modules: "Modules", notifications: "Notifications", rika: "Rika", accounts: "Accounts", keys: "Keys",
    devices: "Devices and apps", agents: "Agents", backup: "Backup", advanced: "Advanced",
  };
  const pages = $derived(SETTINGS_PAGES.filter((page) => page !== "notifications" || applyai || workspace));
  let page = $state<SettingsPage>(untrack(() => (pane.active && settingsPage(location.hash)) || "look"));
  const shown = $derived(pages.includes(page) ? page : "look");

  /** What is under "more", at the end of the page. */
  let folds = $state.raw<Snippet[]>([]);
  /** The page whose "more" is open. */
  let opened = $state<SettingsPage | null>(null);
  const more = $derived(opened === shown);
  provideFolds({
    add(fold) {
      folds = [...folds, fold];
      return () => { folds = folds.filter((one) => one !== fold); };
    },
  });
  $effect(() => {
    void shown;
    return forget;
  });

  /** Opens a page and records it, so Back returns to the previous one. */
  function choose(next: SettingsPage) {
    if (next !== page || settingsPage(location.hash) !== next) history.pushState({ ...history.state, settingsPage: next }, "", `#settings/${next}`);
    page = next;
  }
  /** A bare `#settings` keeps the page shown unless that history entry remembers one. */
  function follow() {
    if (!pane.active) return;
    const named = settingsPage(location.hash);
    if (named === undefined) return;
    page = named ?? SETTINGS_PAGES.find((item) => item === history.state?.settingsPage) ?? page;
  }
  function back(event: KeyboardEvent) {
    if (!pane.active || event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "z") return;
    const target = event.target as HTMLElement;
    if ((focusContext(target) !== "other" && !target.hasAttribute("data-word")) || document.querySelector("dialog[open]")) return;
    if (takeBack()) event.preventDefault();
  }
  onMount(() => {
    if (pane.active && settingsPage(location.hash) === null) history.replaceState({ ...history.state, settingsPage: page }, "");
    window.addEventListener("popstate", follow);
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener("hashchange", follow);
    };
  });

  // On a phone the pages are one scrolling line: the open one is brought into it.
  let index = $state<HTMLElement>();
  $effect(() => {
    void shown;
    const item = index?.querySelector<HTMLElement>('[aria-current="page"]');
    if (item && index && index.scrollWidth > index.clientWidth) index.scrollLeft = item.offsetLeft - (index.clientWidth - item.offsetWidth) / 2;
  });

  /** An add-on change saves at once. */
  async function adoptExternal(next: ModulesState) {
    moduleStore.modules = next;
    await onchange();
  }
</script>

<svelte:window onkeydown={back} />
<!-- svelte-ignore a11y_no_static_element_interactions (the words in it take the keys; it only brings the next one) -->
<div class="settings" data-fills-window data-writes onkeydown={walk}>
  <h1><button type="button" data-calls-sidebar onclick={(event) => pane.callSidebar(!event.detail)}>Settings</button></h1>
  <nav bind:this={index} aria-label="Settings pages">
    {#each pages as id (id)}
      <a href={`#settings/${id}`} aria-current={id === shown ? "page" : undefined} data-tutorial={id === "modules" ? "modules" : undefined} data-word
        onclick={(event) => { if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return; event.preventDefault(); choose(id); }}>{LABELS[id]}</a>
    {/each}
  </nav>
  {#key shown}
    <div class="body settings-rows" data-settings-page={shown}>
      {#if shown === "look"}<LookSettings />
      {:else if shown === "modules"}
        <section class="set-group" aria-label="Modules"><ModulePicker onsaved={onchange} /></section>
        {#if moduleStore.modules}<ExternalModules modules={moduleStore.modules} onstate={adoptExternal} />{/if}
      {:else if shown === "notifications"}<QuietHours />
      {:else if shown === "rika"}<RikaModelSettings {demo} /><ReachSettings /><RikaCustomise /><RikaVoiceSettings /><EmailSettings /><RoutingMemory />
      {:else if shown === "accounts"}<AccountSettings />{#if applyai}<ApplyAccounts />{/if}
      {:else if shown === "keys"}<Keys />
      {:else if shown === "devices"}<Devices /><ConnectedApps /><PhoneSettings />
      {:else if shown === "agents"}<AgentSettings />
      {:else if shown === "backup"}<BackupSettings />
      {:else}<DesktopSettings />{#if workspace}<ClassSettings /><TagSettings />{/if}<BuildSettings />{/if}
      {#if folds.length}
        <section class="set-group" aria-label="More">
          <Row><Act label={more ? "less" : "more"} expanded={more} onact={() => (opened = more ? null : shown)} /></Row>
        </section>
        {#if more}{#each folds as fold (fold)}{@render fold()}{/each}{/if}
      {/if}
    </div>
  {/key}
</div>

<style>
  /* Larger letters are larger here at once: the whole page grows. */
  .settings {
    position: relative;
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    column-gap: 3em;
    padding-left: clamp(24px, 11vw, 168px);
    background: var(--page-fill, var(--canvas));
    color: var(--subtle);
    font: 400 24px / 1.8333 var(--font-ui);
    transition: font-size 300ms cubic-bezier(0.4, 0, 0.2, 1);
  }
  :global(:root[data-density="comfortable"]) .settings {
    font-size: 28px;
  }
  :global(:root[data-theme-through]:not([data-panel-fullscreen])) .settings {
    background: var(--page-fill, none);
  }
  h1 {
    position: absolute;
    top: 16px;
    left: 24px;
    z-index: 1;
    margin: 0;
  }
  h1 button {
    height: 32px;
    padding: 0 11px;
    background: none;
    color: var(--ink);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  nav,
  .body {
    padding-block: 88px;
    overflow: hidden auto;
  }
  nav {
    display: grid;
    align-content: start;
    scrollbar-width: none;
  }
  a {
    color: inherit;
    font: inherit;
    text-decoration: none;
    white-space: nowrap;
  }
  a:is(:hover, :focus-visible, [aria-current="page"]) {
    color: var(--ink);
  }
  a:focus-visible {
    outline-offset: -2px;
  }
  .body {
    padding-right: 64px;
  }
  @media (max-width: 760px) {
    .settings {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto auto minmax(0, 1fr);
      padding: 0;
      color: var(--muted);
      font-size: 20px;
    }
    :global(:root[data-density="comfortable"]) .settings {
      font-size: 23px;
    }
    h1 {
      position: static;
      padding: 8px 9px 0;
    }
    nav {
      position: relative;
      display: flex;
      gap: 20px;
      padding: 0 20px 4px;
      overflow: auto hidden;
    }
    .body {
      padding: 12px 20px 40px;
    }
  }
</style>
