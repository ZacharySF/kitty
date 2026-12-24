// Browser fixture for tests/graph.browser.test.mjs: the canvas map over synthetic nodes.
import { mountGraph } from "/src/lib/graph.ts";

const GROUPS = { Plan: ["Calendar", "Reminders", "Quick notes"], Study: ["Notes", "Flashcards", "Library"], "Job search": ["Jobs", "Queue", "Pipeline"] };
const data = { nodes: [], links: [{ source: "view:notes", target: "view:calendar" }] };
for (const [group, items] of Object.entries(GROUPS)) {
  data.nodes.push({ id: `group:${group}`, label: group, group });
  for (const item of items) {
    const id = `view:${item.toLowerCase().replace(/ /g, "-")}`;
    data.nodes.push({ id, label: item, group });
    data.links.push({ source: `group:${group}`, target: id });
  }
}

const stage = document.getElementById("stage");
const selected = [];
let handle;

window.graphHarness = {
  /** Every node pressed so far. */
  selected,
  async mount() {
    handle = await mountGraph(stage, {
      ...data, layout: "clusters", physics: { repulsion: 60, spring: 0.5, damping: 0.35 }, reducedMotion: true,
      onSelect: (node) => selected.push(node.id),
    });
    await window.graphHarness.settled();
  },
  /** Resolves once every node's viewport position is unchanged across several frames. */
  async settled() {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    let previous = "";
    let stable = 0;
    for (let index = 0; index < 600 && stable < 6; index += 1) {
      await frame();
      const current = JSON.stringify(data.nodes.map((node) => handle.nodePoint(node.id)));
      stable = current === previous && !current.includes("null") ? stable + 1 : 0;
      previous = current;
    }
    if (stable < 6) throw new Error("graph never settled");
  },
  async remove(id) {
    data.nodes = data.nodes.filter((node) => node.id !== id);
    data.links = data.links.filter((link) => link.source !== id && link.target !== id);
    handle.update(data);
    await window.graphHarness.settled();
  },
  ids: () => data.nodes.map((node) => node.id),
  point: (id) => handle.nodePoint(id),
  nodeAt: (x, y) => handle.nodeAt(x, y)?.id ?? null,
  async focus(id) {
    handle.focus(id);
    await window.graphHarness.settled();
  },
  setActive: (active) => handle.setActive(active),
  /** Resizes the stage as a layout change would (a window resize, full screen). */
  async resize(width, height) {
    stage.style.width = `${width}px`;
    stage.style.height = `${height}px`;
    await window.graphHarness.settled();
  },
  stageRect: () => stage.getBoundingClientRect().toJSON(),
};
