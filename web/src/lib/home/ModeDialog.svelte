<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "@nunera/bracket";
  import { buildStore } from "../build.svelte";
  import TemplateGallery from "./TemplateGallery.svelte";
  import { MODE_NAME_MAX, modeTemplate, resolveModes, templateOf } from "./modes";
  import { addMode, setModeTemplate, type ModeDialog } from "./modes.svelte";
  import { TEMPLATES, type Template } from "./templates";

  /**
   * Add mode (a name, or the template's, and a template) or Change template (one mode's), over
   * the template library. Enter on a card or the primary button saves; the mode chip gets the
   * focus back.
   */
  let { request, onclose }: { request: ModeDialog; onclose: () => void } = $props();

  const uid = $props.id();
  const adding = $derived(request.kind === "add");
  const mode = $derived(request.kind === "template" ? resolveModes(buildStore.build.ui.modes).list.find((item) => item.id === request.id) : undefined);
  /** The card chosen first: the mode's own template, or for a new mode the first in the library. */
  function first() {
    if (request.kind === "add") return TEMPLATES[0].id;
    const own = resolveModes(buildStore.build.ui.modes).list.find((item) => item.id === request.id);
    const id = own ? modeTemplate(own, buildStore.build) : "";
    return templateOf(id) ? id : TEMPLATES[0].id;
  }
  let picked = $state(first());
  let name = $state("");
  let refused = $state("");
  const chosen = $derived(templateOf(picked) ?? TEMPLATES[0]);
  const action = $derived(adding ? "Add mode" : "Change template");

  let dialog = $state<HTMLDialogElement>();
  $effect(() => {
    const node = dialog;
    if (!node) return;
    node.showModal();
    // Only opening places the focus; choosing another card later must not reopen the dialog.
    untrack(() => node.querySelector<HTMLElement>(request.kind === "add" ? "input" : `[data-template="${picked}"]`)?.focus());
    return () => node.close();
  });
  function closed() {
    onclose();
    document.querySelector<HTMLElement>("[data-mode-chip]")?.focus();
  }

  async function save(template: Template = chosen) {
    refused = "";
    const saved = request.kind === "add" ? await addMode(name, template.id) : await setModeTemplate(request.id, template.id);
    if (saved) dialog?.close();
    else refused = `Could not save ${adding ? "the mode" : "the template"}. Try again.`;
  }
</script>

<dialog bind:this={dialog} class="workspace-dialog mode-dialog" aria-labelledby={`${uid}-title`} onclose={closed}>
  <header>
    <h2 id={`${uid}-title`}>{adding ? action : `${action} for ${mode?.name ?? "this mode"}`}</h2>
    <button type="button" class="icon-button" aria-label="Close" onclick={() => dialog?.close()}>×</button>
  </header>
  {#if adding}
    <label class="name">Name
      <input bind:value={name} maxlength={MODE_NAME_MAX} placeholder={chosen.name} autocomplete="off"
        onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); void save(); } }} />
    </label>
  {/if}
  <TemplateGallery bind:selected={picked} onuse={(template) => void save(template)} />
  {#if refused}<p role="alert">{refused}</p>{/if}
  <footer>
    <Button variant="solid" intent="primary" onclick={() => void save()}>{action}</Button>
  </footer>
</dialog>

<style>
  .name {
    margin-bottom: 16px;
  }
  .name input {
    max-width: 280px;
  }
</style>
