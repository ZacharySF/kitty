<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import { createClass, loadClasses, type NoteClass } from "./noteClasses";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import { Turns } from "./settings/turns.svelte";
  import Word from "./settings/Word.svelte";
  import { COLOUR, words } from "./settings/words";

  /** Settings → Advanced, classes: what notes, sheets and calendars are filed under, each with its name and colour. */
  const NAME = words({ can: "a name" }), NEW = words({ example: "CHEM 117", can: "a name" });
  let classes = $state.raw<NoteClass[] | null>(null);
  const turns = new Turns();
  const load = async () => { classes = await loadClasses(true); };
  onMount(() => void turns.run("load", load));
  const run = (action: () => Promise<unknown>) => turns.run("class", async () => {
    try { await action(); }
    finally { await load(); }
  });
  /** The class as it is when its turn comes: a change before may have given it another revision. */
  const save = (id: number, part: Partial<NoteClass>) => run(() => {
    const { revision, name, color } = classes!.find((item) => item.id === id)!;
    return api("/study/subjects", { action: "save", id, revision, name, color, ...part });
  });
</script>

<section class="set-group" aria-label="Classes">
  {#if classes}
    {#if classes.length}<h2>Classes</h2>{/if}
    <ul aria-label="Your classes">
      {#each classes as item (item.id)}
        <li><Row><Word name={`Name of ${item.name}`} value={item.name} kind={NAME} max={250} onchange={(name) => save(item.id, { name })} />, <Word name={`Colour of ${item.name}`} value={item.color} kind={COLOUR} title={item.color} onchange={(color) => save(item.id, { color })} />, <Act label="delete" name={`Delete ${item.name}`} note="What is filed under it stays, without a class." onact={() => run(() => api("/study/subjects", { action: "delete", id: item.id, revision: item.revision }))} /></Row></li>
      {/each}
    </ul>
    <Row label="New class"><Word name="New class name" value="" kind={NEW} max={250} adds onchange={(name) => run(() => createClass(name))} /></Row>
  {/if}
  {#if turns.error}<p class="set-note bad" role="alert">{turns.error}</p>{/if}
</section>
