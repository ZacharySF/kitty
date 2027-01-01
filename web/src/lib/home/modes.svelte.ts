import { buildStore, setPreferences } from "../build.svelte";
import { getTheme } from "../themes/catalog";
import { desktop } from "../themes/desktopLook.svelte";
import { themesHere } from "../themes/installed";
import { goTo, resolveModes, type HomeMode } from "./modes";

/** Home's modes and the one in use, as the build keeps them. */
export const homeModes = () => resolveModes(buildStore.build.ui.home);

/** Saves the modes; `use` is the one in use from then on, and its look comes with it, out of the `word` that was pressed for it. */
export function saveModes(modes: HomeMode[], use = homeModes().mode.id, word?: Element): Promise<boolean> {
  const was = homeModes().mode.id;
  if (use === was) return setPreferences({ ui: { home: { modes, mode: use } } });
  const worn = getTheme(buildStore.build.theme.base).id, next = goTo(modes, was, use, worn);
  const other = next.look !== worn && themesHere(desktop.look).some(({ id }) => id === next.look);
  return setPreferences({ ui: { home: { modes: next.modes, mode: use } }, ...(other ? { theme: { base: next.look } } : {}) }, word && { spread: word });
}
export const useMode = (id: string, word?: Element): Promise<boolean> => saveModes(homeModes().list, id, word);
