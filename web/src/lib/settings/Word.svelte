<script lang="ts" generics="T">
  import { tick } from "svelte";
  import { remember } from "./page";
  import { useRow } from "./row";
  import type { Kind, Meant } from "./words";

  /**
   * A value one writes over. Pressed, or with Enter, it is marked; what is typed takes its place, and what that will be stands
   * grey behind it after the first letters. Enter or leaving takes it, Escape leaves it as it was. A value with one other
   * offers that as soon as it is pressed: Enter or a second press takes it. What fits nothing changes nothing; Enter then
   * offers the nearest there is.
   *
   * It is a text field all the same. Its words and its caret are drawn under it, so that they can be as drawn and the grey
   * can stand after what is typed.
   */
  let { value, kind, name, note = "", title, max, disabled = false, start = false, adds = false, onchange }: {
    value: T;
    kind: Kind<T>;
    /** What it is called, where its line alone does not say it. */
    name?: string;
    /** What must be known before it is changed, or before it is changed to `next`. */
    note?: string | ((next: T) => string);
    title?: string;
    /** At most so many letters. */
    max?: number;
    disabled?: boolean;
    /** It is written into as soon as it is there. */
    start?: boolean;
    /** What is written makes something new, and the word is empty again. */
    adds?: boolean;
    /** False when it was refused: it stays what it was. */
    onchange: (next: T) => unknown;
  } = $props();
  const row = useRow();
  const id = $props.id();
  let field = $state<HTMLInputElement>();
  let on = $state(false);
  /** What was typed since it was pressed; null before the first letter. */
  let typed = $state<string | null>(null);
  /** The nearest to what fitted nothing. */
  let near = $state.raw<Meant<T> | null>(null);
  /** What was taken, until what it is a part of says so too. */
  let sent = $state<string | null>(null);
  /** Where the caret is. */
  let at = $state(0);

  const text = $derived(sent ?? kind.say(value));
  const other = $derived(kind.all?.length === 2 ? kind.all.find((one) => one !== value) : undefined);
  const offer = $derived(near ?? (other === undefined ? null : { value: other, said: kind.say(other), fits: true }));
  const meant = $derived(on && typed !== null ? kind.read(typed, value) : null);
  const grey = $derived.by(() => {
    if (!on) return "";
    if (typed === null ? !text && !offer : !typed) return kind.example ?? "";
    if (typed === null) return offer ? ` ${offer.said}` : "";
    if (kind.secret) return "";
    // Like this, it would be something.
    if (!meant) return kind.example ? ` ${kind.example}` : "";
    return meant.said.toLowerCase().startsWith(typed.toLowerCase()) ? meant.said.slice(typed.length) : ` ${meant.said}`;
  });
  const shown = $derived(typed === null ? text : kind.secret ? "•".repeat(Math.min(typed.length, 24)) : typed);
  const caret = $derived(typed === null || kind.secret ? shown.length : at);
  const sentence = () => (typeof note === "string" ? note : note((typed === null ? offer?.value : meant?.value) ?? value));

  function open() {
    on = true;
    typed = near = null;
    row?.say(sentence);
  }
  function begin() {
    open();
    field?.focus({ preventScroll: true });
    field?.select();
  }
  function close() {
    on = false;
    typed = near = null;
    row?.say(null);
  }
  async function take({ value: next }: Meant<T>) {
    const was = value;
    close();
    if (next === was && !kind.secret) return;
    sent = kind.secret ? "set" : kind.say(next);
    const kept = await onchange(next);
    sent = null;
    if (kept !== false && !adds && !kind.secret) remember(() => onchange(was));
  }
  async function enter() {
    if (typed === null) return offer ? take(offer) : close();
    if (meant?.fits) return take(meant);
    if (!meant) return typed.trim() && kind.example ? undefined : close();
    near = meant;
    typed = null;
    await tick();
    field?.select();
  }
  /** ↑ and ↓ while it is written: the one before or after what it would be. */
  async function step(by: 1 | -1) {
    const all = kind.all!, from = all.indexOf(meant?.value ?? value);
    typed = kind.say(all[(from + by + all.length) % all.length]);
    await tick();
    field?.select();
  }
  function key(event: KeyboardEvent) {
    if (event.isComposing) return;
    const { key } = event, plain = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (key === "Enter" || (key === " " && plain && typed === null && kind.all)) {
      event.preventDefault();
      if (on) void enter();
      else begin();
    } else if (!on) return;
    else if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (key === "ArrowUp" || key === "ArrowDown") {
      event.preventDefault();
      if (plain && kind.all) void step(key === "ArrowDown" ? 1 : -1);
    } else if (key.startsWith("Arrow") || ((event.ctrlKey || event.metaKey) && typed !== null)) event.stopPropagation();
  }
  function press(event: MouseEvent) {
    if (event.button || disabled) return;
    if (on && (typed !== null || !offer)) return;
    event.preventDefault();
    // Something grave is not done by a double click.
    if (!on) begin();
    else if (!sentence() || event.detail < 2) void take(offer!);
  }
  const look = () => { if (on && field && document.activeElement === field) at = field.selectionEnd ?? 0; };
  function input() {
    if (!on) open();
    typed = field!.value;
    look();
  }
  function leave() {
    // The window was left, not the word.
    if (!on || document.activeElement === field) return;
    if (meant?.fits) void take(meant);
    else close();
  }
  $effect(() => { if (start) begin(); });
</script>

<svelte:document onselectionchange={look} />
<span class="word" class:marked={on} class:empty={!text}>
  <input bind:this={field} type={kind.secret ? "password" : "text"} value={typed ?? (kind.secret ? "" : text)} maxlength={max} {disabled} data-word data-own-caret
    role={kind.all ? "combobox" : undefined} aria-autocomplete={kind.all ? "inline" : undefined} aria-expanded={kind.all ? false : undefined}
    aria-label={name ?? row?.label} aria-describedby={on && row ? `${id}-can ${row.id}` : `${id}-can`} aria-invalid={typed && !meant?.fits ? true : undefined}
    title={title ?? (kind.all && kind.all.length > 2 && kind.all.length < 9 ? kind.can : undefined)}
    autocomplete={kind.secret ? "new-password" : "off"} spellcheck="false" enterkeyhint="done"
    onmousedown={press} onclick={(event) => { if (!event.detail && !disabled) void (on ? enter() : begin()); }} oninput={input} onkeydown={key} onblur={leave} />
  <span class="drawn" aria-hidden="true">{#if on}{shown.slice(0, caret)}<u></u>{shown.slice(caret)}{#if grey}<i>{grey}</i>{/if}{:else}{text}{/if}{"\u200b"}</span>
  <span class="sr-only" id={`${id}-can`}>{kind.secret && text ? `${text}, ` : ""}{kind.can}</span>
  <span class="sr-only" aria-live="polite">{#if on && typed && meant && !kind.secret && grey}{meant.fits ? "" : "nearest: "}{meant.said}{:else if on && typed === null && offer}Enter for {offer.said}{/if}</span>
</span>
