<script lang="ts" module>
  /** The recall note template; the session notes or a record's notes take it. */
  export const RECALL_TEMPLATE = "Recall question:\nMy answer without looking:\nSource comparison / gap:\nNext practice step:";
  /** The reflection note template. */
  export const REFLECTION_TEMPLATE = "What I retrieved:\nWhat I could not explain yet:\nDistractions / friction:\nOne next action:";
</script>

<script lang="ts">
  import AIReview from "../AIReview.svelte";

  /** One helper of the Tools rail: the recall or reflection note template, or optional AI study suggestions. */
  let { helper, text = $bindable(), demo, active, ontemplate, onresult }: {
    helper: "recall" | "reflect" | "ai";
    text: string;
    demo: boolean;
    active: boolean;
    ontemplate: (template: string) => void;
    onresult: (text: string) => void;
  } = $props();
  const textId = $props.id();
</script>

{#if helper === "recall"}
  <section class="helper" aria-labelledby="{textId}-recall">
    <header class="bar">
      <h3 id="{textId}-recall">Active recall</h3>
      <button type="button" class="pill primary" onclick={() => ontemplate(RECALL_TEMPLATE)}>Use recall note template</button>
    </header>
    <ol class="steps">
      <li>Close the material. Explain the central idea in your own words.</li>
      <li>Write three questions you should be able to answer.</li>
      <li>Answer without looking, then compare with your source.</li>
      <li>Mark the gap and revisit it in a later session.</li>
    </ol>
  </section>
{:else if helper === "reflect"}
  <section class="helper" aria-labelledby="{textId}-reflect">
    <header class="bar">
      <h3 id="{textId}-reflect">Reflection</h3>
      <button type="button" class="pill primary" onclick={() => ontemplate(REFLECTION_TEMPLATE)}>Use reflection template</button>
    </header>
    <ul class="steps">
      <li>What could I retrieve unaided?</li>
      <li>What caused friction?</li>
      <li>What will I do differently in the next session?</li>
    </ul>
  </section>
{:else}
  <section class="helper" aria-labelledby="{textId}-ai">
    <header class="bar"><h3 id="{textId}-ai">AI study suggestions</h3></header>
    <div class="body">
      <p class="muted">Running sends this text off-device; suggestions never change plans.</p>
      <label class="text-field"><span class="label">Selected text</span>
        <textarea rows="8" bind:value={text} maxlength="100000" placeholder="Paste a passage or requirements you deliberately want to send."></textarea>
      </label>
      <AIReview purpose="study-plan" {text} {demo} {active} {onresult} />
    </div>
  </section>
{/if}

<style>
  .helper {
    display: grid;
    align-content: start;
    min-width: 0;
  }
  .bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    min-height: var(--control-h);
    padding: 10px 16px;
    border-bottom: 1px solid var(--hairline);
  }
  .helper .bar h3 {
    margin: 0 auto 0 0;
    font: 600 var(--fs-subheading) / 1.3 var(--font-ui);
  }
  .steps {
    display: grid;
    gap: 10px;
    max-width: 62ch;
    margin: 0;
    padding: 16px 16px 20px 36px;
    line-height: 1.5;
  }
  .body {
    display: grid;
    gap: 12px;
    max-width: 72ch;
    padding: 14px 16px 20px;
  }
  .helper .body p {
    margin: 0;
    font-size: var(--fs-label);
  }
  .text-field {
    display: grid;
    gap: 5px;
  }
  .label {
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
  }
</style>
