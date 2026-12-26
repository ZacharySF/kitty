import { buildStore, setPreferences } from "../build.svelte";
import { resolveModes, type HomeMode } from "./modes";

/** Home's modes and the one in use, as the build keeps them. */
export const homeModes = () => resolveModes(buildStore.build.ui.home);

export const useMode = (id: string): Promise<boolean> => setPreferences({ ui: { home: { mode: id } } });
/** Saves the modes; `use` is the one in use from then on. */
export const saveModes = (modes: HomeMode[], use = homeModes().mode.id): Promise<boolean> => setPreferences({ ui: { home: { modes, mode: use } } });
