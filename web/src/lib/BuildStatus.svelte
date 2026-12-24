<script lang="ts">
  /**
   * The safe-mode control and build notices, mounted by main.ts outside #app.
   * It sits in the top layer with hard-coded inline styles (no CSS variables), so
   * neither theme tokens nor custom CSS can hide, move or recolour it.
   */
  import { buildStore, toggleSafe } from "./build.svelte";

  let dismissedProblem = $state("");
  let dismissedError = $state("");
  const problem = $derived(buildStore.invalid ? buildStore.problems.find((item) => item.severity === "error") ?? buildStore.problems[0] : undefined);
  const problemKey = $derived(problem ? `${buildStore.revision}:${problem.line}:${problem.message}` : "");
  const showProblem = $derived(!!problem && problemKey !== dismissedProblem);
  const showError = $derived(!!buildStore.error && buildStore.error !== dismissedError);
  const showSafe = $derived(buildStore.safe || buildStore.custom);
  const visible = $derived(showSafe || showProblem || showError);
  const inApp = document.documentElement.dataset.surface !== "quick-note";

  /** Into the top layer when the browser has popovers; otherwise the highest fixed layer. */
  function topLayer(node: HTMLElement) {
    if (typeof node.showPopover !== "function") return;
    try { node.showPopover(); } catch { /* Already shown, or not connected yet. */ }
  }

  const box = "position:fixed;inset:auto auto 0 12px;margin:0;z-index:2147483647;display:grid;gap:6px;max-width:min(560px,calc(100vw - 24px));padding:8px 8px 8px 14px;border:1px solid #6a6a6a;border-radius:8px;background:#141414;color:#f2f2f2;font:13px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;overflow:visible;visibility:visible;opacity:1;transform:none;filter:none;pointer-events:auto";
  const row = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0;padding:0;color:#f2f2f2;font:inherit;visibility:visible";
  const button = "all:unset;cursor:pointer;padding:5px 11px;border:1px solid #6a6a6a;border-radius:6px;background:#242424;color:#ffffff;font:500 13px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;visibility:visible;display:inline-block";
  const close = `${button};padding:5px 9px;border-color:transparent;background:transparent`;
</script>

{#if visible}
  <div popover="manual" {@attach topLayer} role="region" aria-label="Build status" data-build-status style={`${box};bottom:10px`}>
    {#if showProblem && problem}
      <p role="status" style={row} data-build-problem>
        <span><strong style="font-weight:600;color:#ffb4a8">Your build file has an error</strong> on line {problem.line}: {problem.message}. The last good one stays in use.</span>
        {#if inApp}<button type="button" style={button} onclick={() => (buildStore.editorOpen = true)}>Open editor</button>{/if}
        <button type="button" style={close} aria-label="Dismiss build file error" onclick={() => (dismissedProblem = problemKey)}>×</button>
      </p>
    {/if}
    {#if showError}
      <p role="alert" style={row} data-build-error>
        <span>{buildStore.error}</span>
        <button type="button" style={close} aria-label="Dismiss build message" onclick={() => (dismissedError = buildStore.error)}>×</button>
      </p>
    {/if}
    {#if showSafe}
      <p style={row} data-safe-control>
        {#if buildStore.safe}
          <span>Custom style is off</span>
          <button type="button" style={button} onclick={toggleSafe} title="Ctrl+Alt+Shift+S">Turn on</button>
        {:else}
          <span>Custom style is on</span>
          <button type="button" style={button} onclick={toggleSafe} title="Safe mode, in this window: Ctrl+Alt+Shift+S">Turn off</button>
        {/if}
      </p>
    {/if}
  </div>
{/if}
