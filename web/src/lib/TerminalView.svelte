<script lang="ts">
  import { onMount } from "svelte";
  import { Terminal } from "@xterm/xterm";
  import { FitAddon } from "@xterm/addon-fit";
  import "@xterm/xterm/css/xterm.css";
  import { api, socketProtocols } from "./api";
  import { getTheme } from "./themes/catalog";
  import { terminalSocketUrl, terminalTheme } from "./terminal";
  import TerminalAgents from "./TerminalAgents.svelte";

  /**
   * One herdr client for rika!'s session, drawn transparent in the Harness theme (herdr's own colours).
   * data-kitty-terminal covers xterm's hidden textarea, so bare letters and Ctrl+F reach the shell;
   * Ctrl+Shift+F still fills the screen with it.
   */
  let { label }: { label: string } = $props();

  const { roles } = getTheme("harness");
  let host = $state<HTMLDivElement>();
  let phase = $state<"connecting" | "open" | "closed">("connecting");
  let problem = $state("");
  /** Something is on the terminal: what there is to say goes under it, not in its place. */
  let drawn = $state(false);
  let generation = 0;
  let terminal: Terminal | undefined;
  let socket: WebSocket | undefined;
  const encoder = new TextEncoder();

  function send(data: string | Uint8Array) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(data);
  }

  async function connect() {
    const attempt = ++generation;
    socket?.close();
    phase = "connecting";
    try {
      const { token, socket: path } = await api<{ token: string; socket: string }>("/terminal/session", {});
      const protocols = await socketProtocols();
      if (attempt !== generation || !terminal) return;
      const next = new WebSocket(terminalSocketUrl(window.location, path, token, terminal.cols, terminal.rows), protocols);
      next.binaryType = "arraybuffer";
      let opened = false;
      next.onopen = () => {
        opened = true;
        if (attempt === generation) phase = "open";
      };
      next.onmessage = (event) => {
        drawn = true;
        terminal?.write(typeof event.data === "string" ? event.data : new Uint8Array(event.data as ArrayBuffer));
      };
      next.onclose = () => {
        if (attempt === generation) closed(opened ? "Detached. The session keeps running." : "herdr did not answer.");
      };
      socket = next;
    } catch (cause) {
      if (attempt === generation) closed((cause as Error).message);
    }
  }
  function closed(why: string) {
    phase = "closed";
    problem = why;
  }

  const font = getComputedStyle(document.documentElement).getPropertyValue("--font-code").trim() || "monospace";
  onMount(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    // xterm measures its cells once, as it opens: with the font still on its way every row and column would be off.
    void document.fonts.load(`13px ${font}`).catch(() => {}).then(() => { if (!gone) stop = start(); });
    return () => {
      gone = true;
      stop?.();
    };
  });
  function start() {
    const term = new Terminal({
      allowTransparency: true,
      theme: terminalTheme(roles),
      fontFamily: font,
      fontSize: 13,
      cursorBlink: true,
      scrollback: 0,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host!);
    terminal = term;
    const refit = () => { if (host?.isConnected && host.clientHeight > 0) fit.fit(); };
    refit();
    term.onData((data) => send(encoder.encode(data)));
    term.onBinary((data) => send(Uint8Array.from(data, (char) => char.charCodeAt(0))));
    term.onResize(({ cols, rows }) => send(JSON.stringify({ type: "resize", cols, rows })));
    const resize = new ResizeObserver(refit);
    resize.observe(host!);
    void connect();
    return () => {
      generation += 1;
      resize.disconnect();
      socket?.close();
      term.dispose();
      terminal = undefined;
    };
  }
</script>

<section class="terminal-view" data-fills-window data-kitty-terminal data-kitty-panel="terminal" tabindex="-1" aria-label={label}>
  <div class="host" style:--ground={roles.void} bind:this={host}></div>
  {#if phase === "closed" || (phase === "connecting" && !drawn)}
    <p class="notice" class:alone={!drawn} role="status">
      {phase === "closed" ? problem : "Connecting…"}
      {#if phase === "closed"}<button class="button" onclick={connect}>Reconnect</button>{/if}
    </p>
  {/if}
  <TerminalAgents />
</section>

<style>
  .terminal-view {
    position: relative;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 0 0 var(--r-panel) var(--r-panel);
  }
  .host {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  /* herdr draws in light ink on every theme, so a light one gives it a dark ground (Harness's). */
  :global(:root[data-scheme="light"]) .terminal-view:not(:has(.alone)) .host {
    background: var(--ground);
  }
  .host :global(.xterm),
  .host :global(.xterm-viewport),
  .host :global(.xterm-screen) {
    background: transparent !important;
  }
  /* The margin is xterm's own, which is what its fit takes off the rows and columns. */
  .host :global(.xterm) {
    height: 100%;
    padding: 6px 4px 6px 8px;
  }
  .notice {
    display: flex;
    align-items: center;
    flex: none;
    gap: 12px;
    max-width: none;
    margin: 0;
    padding: 6px 8px 6px 14px;
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .notice .button { margin-left: auto; }
  /* Nothing to see behind it: the line is the page. */
  .notice.alone {
    position: absolute;
    inset: 0;
    flex-direction: column;
    justify-content: center;
    padding: 24px;
    border: 0;
    text-align: center;
  }
  .notice.alone .button { margin: 0; }
</style>
