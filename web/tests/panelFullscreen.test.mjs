// Full screen for one panel never steals typing.
// node --experimental-strip-types --test tests/panelFullscreen.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ESCAPE_ATTRIBUTE, FULLSCREEN_ATTRIBUTE, PANEL_ATTRIBUTE, TERMINAL_ATTRIBUTE, createPanelFullscreen, focusContext } from '../src/lib/panelFullscreen.ts';

function element(tagName, { parent = null, type, editable = false, attributes = {} } = {}) {
  const attrs = new Map(Object.entries(attributes));
  return {
    tagName: tagName.toUpperCase(), type, parentElement: parent, isConnected: true,
    get isContentEditable() { return editable || Boolean(parent?.isContentEditable); },
    hasAttribute: name => attrs.has(name),
    setAttribute(name, value) { attrs.set(name, value); },
    removeAttribute(name) { attrs.delete(name); },
    contains(other) { for (let node = other; node; node = node.parentElement) if (node === this) return true; return false; },
    focus() { this.focused = true; },
  };
}
/** `page`: the panel the page on screen is as a whole, if it is one. */
function setup({ page = () => null, writes } = {}) {
  const root = element('html');
  const view = element('section', { attributes: { [PANEL_ATTRIBUTE]: 'view' } });
  const graph = element('div', { parent: view, attributes: { [PANEL_ATTRIBUTE]: 'graph' } });
  const terminal = element('section', { attributes: { [PANEL_ATTRIBUTE]: 'terminal', [TERMINAL_ATTRIBUTE]: '' } });
  const terminalInput = element('textarea', { parent: terminal });
  const state = { blocked: false };
  const panels = createPanelFullscreen({
    root, view: () => view, pagePanel: () => page(graph), writes, blocked: () => state.blocked, activeElement: () => null,
  });
  function press(key, target = view, extra = {}) {
    const event = { key, target, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false,
      repeat: false, isComposing: false, defaultPrevented: false, stopped: false, ...extra,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
    panels.keydownCapture(event);
    return event;
  }
  return { root, view, graph, terminal, terminalInput, panels, press, state };
}
const chord = { ctrlKey: true, shiftKey: true };

test('F takes the nearest focused panel; F or Esc restores the layout', () => {
  const { root, view, graph, panels, press } = setup();
  const child = element('button', { parent: graph });
  const enter = press('f', child);
  assert.equal(panels.active(), graph);
  assert.ok(graph.hasAttribute(FULLSCREEN_ATTRIBUTE));
  assert.equal(view.hasAttribute(FULLSCREEN_ATTRIBUTE), false);
  assert.equal(enter.defaultPrevented, true, 'F must not also run a page action');
  assert.equal(enter.stopped, true);
  press('f', child);
  assert.equal(panels.active(), null);
  assert.equal(root.hasAttribute(FULLSCREEN_ATTRIBUTE), false);
  press('F', element('button'));
  assert.equal(panels.active(), view, 'outside panels, use the active view');
  press('Escape');
  assert.equal(panels.active(), null);
});

test('a page that is one panel fills the screen without its header, wherever the focus is', () => {
  const { view, graph, panels, press } = setup({ page: (graph) => graph });
  const header = element('button', { parent: view });
  for (const target of [header, view, element('body')]) {
    press('f', target, { ctrlKey: true });
    assert.equal(panels.active(), graph, target.tagName);
    press('f', target, { ctrlKey: true });
    assert.equal(panels.active(), null, `${target.tagName}: Ctrl+F leaves it`);
  }
});

test('typing keeps bare F and Escape; Ctrl+Shift+F toggles from inside an editor', () => {
  const { view, panels, press } = setup();
  const editor = element('div', { parent: view, editable: true });
  const targets = [
    ...['text', 'search', 'email', 'number', 'password', 'url', 'tel', 'date'].map(type => element('input', { parent: view, type })),
    element('textarea', { parent: view }), element('select', { parent: view }),
    editor, element('span', { parent: editor }),
  ];
  for (const fullscreen of [false, true]) {
    if (fullscreen) press('f');
    for (const target of targets) {
      assert.equal(focusContext(target), 'text');
      assert.equal(press('f', target).defaultPrevented, false, target.tagName);
      assert.equal(press('Escape', target).defaultPrevented, false, `${target.tagName}: Escape first leaves the field`);
      assert.equal(panels.active(), fullscreen ? view : null, target.tagName);
    }
  }
  press('Escape');
  const span = targets.at(-1);
  assert.equal(press('F', span, chord).defaultPrevented, true);
  assert.equal(panels.active(), view, 'the chord fullscreens the editor’s panel');
  assert.equal(press('F', span, chord).defaultPrevented, true);
  assert.equal(panels.active(), null, 'the chord exits from inside the editor too');
});

test('on a page that writes every letter into its line, F is a letter; the chords and Escape stay', () => {
  const { view, panels, press } = setup({ writes: () => true });
  assert.equal(press('f').defaultPrevented, false);
  assert.equal(panels.active(), null);
  press('f', view, { ctrlKey: true });
  assert.equal(panels.active(), view);
  press('Escape');
  assert.equal(panels.active(), null);
});

test('Escape ends what plays in a view before it leaves full screen', () => {
  const { view, panels, press } = setup();
  const page = element('div', { parent: view }), canvas = element('canvas', { parent: page });
  press('f', canvas);
  page.setAttribute(ESCAPE_ATTRIBUTE, '');
  assert.equal(press('Escape', canvas).defaultPrevented, false);
  assert.equal(panels.active(), view);
  page.removeAttribute(ESCAPE_ATTRIBUTE);
  press('Escape', canvas);
  assert.equal(panels.active(), null);
});

test('the visible button toggles its own panel and reports each change', () => {
  const root = element('html');
  const view = element('section', { attributes: { [PANEL_ATTRIBUTE]: 'view' } });
  const button = element('button', { parent: view });
  const changes = [];
  const panels = createPanelFullscreen({
    root, view: () => null, pagePanel: () => null, blocked: () => false, activeElement: () => button, changed: (panel) => changes.push(panel),
  });
  panels.toggle(button);
  assert.equal(panels.active(), view);
  assert.equal(button.focused, undefined, 'focus stays on the button');
  panels.toggle(button);
  assert.equal(panels.active(), null);
  assert.deepEqual(changes, [view, null]);
});

test('terminal marker protects its inner textarea; Ctrl+Shift+F toggles and Esc exits', () => {
  const { terminal, terminalInput, panels, press } = setup();
  assert.equal(focusContext(terminalInput), 'terminal');
  assert.equal(focusContext(terminal), 'other', 'the root reads no keys: Ctrl+F there leaves full screen');
  assert.equal(press('f', terminalInput).defaultPrevented, false);
  assert.equal(panels.active(), null);
  assert.equal(press('F', terminalInput, chord).stopped, true);
  assert.equal(panels.active(), terminal);
  assert.equal(press('f', terminalInput).defaultPrevented, false);
  assert.equal(panels.active(), terminal, 'bare f still reaches the shell');
  press('F', terminalInput, chord);
  assert.equal(panels.active(), null);
  press('F', terminalInput, chord);
  press('Escape', terminalInput);
  assert.equal(panels.active(), null);
});

test('composition, repeat, unrelated modifiers, consumed events and dialogs retain their keys', () => {
  const { panels, press, state } = setup();
  for (const flag of ['isComposing', 'repeat', 'altKey', 'metaKey', 'shiftKey', 'defaultPrevented']) {
    assert.equal(press('f', undefined, { [flag]: true }).stopped, false, flag);
    assert.equal(panels.active(), null, flag);
  }
  state.blocked = true;
  press('f');
  assert.equal(panels.active(), null);
  state.blocked = false;
  press('f');
  state.blocked = true;
  press('Escape');
  assert.notEqual(panels.active(), null, 'a dialog owns Escape until it closes');
});

test('Ctrl+F toggles the panel from anywhere, editors included; a terminal keeps it for the shell', () => {
  const { view, terminalInput, panels, press, state } = setup();
  const ctrl = { ctrlKey: true };
  const field = element('input', { parent: view, type: 'search' });
  const editor = element('div', { parent: view, editable: true });
  for (const target of [view, field, editor]) {
    const enter = press('f', target, ctrl);
    assert.equal(enter.defaultPrevented, true, `${target.tagName}: no find-in-page or page action`);
    assert.equal(panels.active(), view, target.tagName);
    press('F', target, ctrl);
    assert.equal(panels.active(), null, `${target.tagName}: Ctrl+F exits too`);
  }
  assert.equal(press('f', terminalInput, ctrl).defaultPrevented, false, 'Ctrl+F is forward-char in the shell');
  assert.equal(panels.active(), null);
  state.blocked = true;
  assert.equal(press('f', view, ctrl).defaultPrevented, false, 'an open dialog keeps its own Ctrl+F');
  assert.equal(panels.active(), null);
});
