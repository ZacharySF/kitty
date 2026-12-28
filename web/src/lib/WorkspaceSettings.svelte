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
  import { onMount, untrack } from "svelte";
  import type { ModuleId, ModulesState } from "./api";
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
  import Icon from "./Icon.svelte";
  import Keys from "./Keys.svelte";
  import LookSettings from "./LookSettings.svelte";
  import ModulePicker from "./ModulePicker.svelte";
  import { moduleStore } from "./modulePicker.svelte";
  import { activeModules } from "./modules.svelte";
  import PhoneSettings from "./PhoneSettings.svelte";
  import QuietHours from "./QuietHours.svelte";
  import RikaCustomise from "./rika/RikaCustomise.svelte";
  import RikaModelSettings from "./rika/RikaModelSettings.svelte";
  import RikaVoiceSettings from "./rika/RikaVoiceSettings.svelte";
  import EmailSettings from "./rika/settings/EmailSettings.svelte";
  import ReachSettings from "./rika/settings/ReachSettings.svelte";
  import RoutingMemory from "./rika/settings/RoutingMemory.svelte";
  import "./settingsRows.css";
  import TagSettings from "./TagSettings.svelte";
  import { usePageList, useWorkspaceContext } from "./workspaceContext.svelte";

  /** Settings: a short list of pages on the left, the one open beside it. Everything but the modules saves as it is changed. */
  let { demo, onchange }: { demo: boolean; onchange: () => Promise<void> } = $props();
  const pane = useWorkspaceContext();
  usePageList(() => ({ label: "settings" }));
  const applyai = $derived(activeModules.enabled.includes("applyai"));
  const workspace = $derived(activeModules.enabled.includes("workspace"));
  const PAGES: Record<SettingsPage, { label: string; icon: string }> = {
    look: { label: "Look", icon: "look" },
    modules: { label: "Modules", icon: "modules" },
    notifications: { label: "Notifications", icon: "bell" },
    rika: { label: "Rika", icon: "actor-rika" },
    accounts: { label: "Accounts", icon: "profile" },
    keys: { label: "Keys", icon: "key" },
    devices: { label: "Devices and apps", icon: "device" },
    agents: { label: "Agents", icon: "actor-agent" },
    backup: { label: "Backup", icon: "backup" },
    advanced: { label: "Advanced", icon: "customise" },
  };
  const pages = $derived(SETTINGS_PAGES.filter((page) => page !== "notifications" || applyai || workspace));
  let page = $state<SettingsPage>(untrack(() => (pane.active && settingsPage(location.hash)) || "look"));
  const shown = $derived(pages.includes(page) ? page : "look");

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

  // The module picker's switches, kept here so they survive a visit to another page.
  let moduleOverrides = $state<Partial<Record<ModuleId, boolean>>>({});
  const modulesDirty = $derived(
    Object.entries(moduleOverrides).some(([id, on]) => !!moduleStore.modules && moduleStore.modules.configured.includes(id as ModuleId) !== on),
  );
  export function hasUnsavedChanges() { return modulesDirty; }
  $effect(() => {
    pane.setStatus(modulesDirty ? { state: "unsaved", detail: "Unsaved module selection" } : null);
    return () => pane.setStatus(null);
  });
  /** An add-on change saves at once; an unsaved built-in selection stays as the user left it. */
  async function adoptExternal(next: ModulesState) {
    moduleStore.modules = next;
    await onchange();
  }
</script>

<div class="settings" data-fills-window>
  <nav bind:this={index} aria-label="Settings pages">
    {#each pages as id (id)}
      <a class="item choice" href={`#settings/${id}`} aria-current={id === shown ? "page" : undefined} data-tutorial={id === "modules" ? "modules" : undefined}
        onclick={(event) => { if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return; event.preventDefault(); choose(id); }}
        ><Icon name={PAGES[id].icon} size={16} />{PAGES[id].label}</a>
    {/each}
  </nav>
  {#key shown}
    <div class="body settings-rows" data-settings-page={shown}>
      {#if shown === "look"}<LookSettings />
      {:else if shown === "modules"}
        <section class="set-group" aria-label="Modules"><ModulePicker bind:overrides={moduleOverrides} onsaved={onchange} /></section>
        {#if moduleStore.modules}<ExternalModules modules={moduleStore.modules} onstate={adoptExternal} />{/if}
      {:else if shown === "notifications"}<QuietHours />
      {:else if shown === "rika"}<RikaModelSettings {demo} /><ReachSettings /><RikaCustomise /><RikaVoiceSettings /><EmailSettings /><RoutingMemory />
      {:else if shown === "accounts"}<AccountSettings />{#if applyai}<ApplyAccounts />{/if}
      {:else if shown === "keys"}<Keys />
      {:else if shown === "devices"}<Devices /><ConnectedApps /><PhoneSettings />
      {:else if shown === "agents"}<AgentSettings />
      {:else if shown === "backup"}<BackupSettings />
      {:else}<DesktopSettings />{#if workspace}<ClassSettings /><TagSettings />{/if}<BuildSettings />{/if}
    </div>
  {/key}
</div>

<style>
  .settings {
    display: grid;
    grid-template-columns: 208px minmax(0, 1fr);
  }
  nav {
    position: relative;
    display: grid;
    align-content: start;
    gap: 1px;
    padding: 12px 8px;
    border-right: 1px solid var(--hairline);
    overflow-y: auto;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 11px;
    min-height: 34px;
    padding: 0 10px;
    border-radius: var(--r-control);
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
    text-decoration: none;
    white-space: nowrap;
  }
  .item:is(:hover, [aria-current="page"]) {
    color: var(--ink);
  }
  .item[aria-current="page"] {
    background: var(--wash);
  }
  .item:focus-visible {
    outline-offset: -2px;
  }
  .body {
    display: grid;
    align-content: start;
    gap: 16px;
    padding: 20px var(--page-x) 40px;
    overflow-y: auto;
  }
  .body > :global(*) {
    width: 100%;
    max-width: 760px;
  }
  @media (max-width: 760px) {
    .settings {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    nav {
      display: flex;
      padding: 6px 8px;
      border-right: 0;
      border-bottom: 1px solid var(--hairline);
      overflow: auto hidden;
      scrollbar-width: none;
    }
    .body {
      padding: 14px 14px 32px;
    }
  }
</style>
