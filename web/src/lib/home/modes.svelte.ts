/**
 * Modes in this window (home/modes.ts): the switcher (Ctrl + Shift + M), the dialog that adds
 * a mode or changes one's template (the mode chip's menu, Ctrl K) and the saves behind them.
 * `said` is the last switch, for the chip's live region.
 */
import { buildStore, setPreferences } from "../build.svelte";
import { deepMerge, type PreferencePatch } from "../buildCore";
import { changeTemplate, removeMode, renameMode, resolveModes, switchMode, withMode } from "./modes";
import { homeEditor } from "./templatePicker.svelte";

export type ModeDialog = { kind: "add" } | { kind: "template"; id: string };
export const modeUi = $state<{ switcher: boolean; dialog: ModeDialog | null; said: string }>({ switcher: false, dialog: null, said: "" });

const modes = () => resolveModes(buildStore.build.ui.modes);

/** Home's open edit is saved first (its Done), so what is being arranged stays with the mode it was made in. */
function settleEdit() {
  if (homeEditor.on) window.dispatchEvent(new CustomEvent("kitty:edit-home"));
}

/** Applies `patch` (at once, then saved) and says the mode it leaves current when that changed. */
function save(patch: PreferencePatch | null): Promise<boolean> {
  if (!patch) return Promise.resolve(false);
  const before = modes().current;
  const saving = setPreferences(patch);
  const after = modes();
  if (after.current !== before) modeUi.said = `${after.list.find((mode) => mode.id === after.current)?.name ?? ""} mode`;
  return saving;
}

/** Switch to mode `id`: the home in use stays with the mode being left. */
export function useMode(id: string): Promise<boolean> {
  if (id === modes().current) return Promise.resolve(true);
  settleEdit();
  return save(switchMode(buildStore.build, id));
}

/** Add a mode from `template` (named `name`, or after the template) and switch to it. */
export function addMode(name: string, template: string): Promise<boolean> {
  const before = modes();
  const next = withMode(before, { name, template });
  if (next === before) return Promise.resolve(false);
  settleEdit();
  return save(switchMode(deepMerge(buildStore.build, { ui: { modes: next } }), next.list[next.list.length - 1].id));
}

export function setModeName(id: string, name: string): Promise<boolean> {
  const before = modes();
  const next = renameMode(before, id, name);
  return next === before ? Promise.resolve(false) : save({ ui: { modes: next } });
}

/** Give mode `id` the template `template`: the mode in use is arranged by it at once. */
export function setModeTemplate(id: string, template: string): Promise<boolean> {
  settleEdit();
  return save(changeTemplate(buildStore.build, id, template));
}

/** Remove mode `id` and its kept home; removing the mode in use switches to the next. */
export function dropMode(id: string): Promise<boolean> {
  settleEdit();
  return save(removeMode(buildStore.build, id));
}
