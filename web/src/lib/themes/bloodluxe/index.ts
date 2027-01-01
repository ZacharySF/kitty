import type { ThemeModule } from "../contract";
import Art from "./Art.svelte";
import { cover } from "./cover";
import EmptyArt from "./EmptyArt.svelte";
import LoaderArt from "./LoaderArt.svelte";
import "../kitty/black.css";
import "../cover/cover.css";

/** BloodLuxe: the album's own cover behind every page, its sky flowing; the kneeling knight where nothing is, the orb with the eye while something loads. */
const bloodluxe: ThemeModule = { Art, ready: () => cover.load(), EmptyArt, LoaderArt, figure: true };

export default bloodluxe;
