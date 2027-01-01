import type { ThemeModule } from "../contract";
import Art from "./Art.svelte";
import EmptyArt from "./EmptyArt.svelte";
import LoaderArt from "./LoaderArt.svelte";
import "../kitty/black.css";
import "../cover/cover.css";

/** red: the cover's cross swings on its chain behind every page; the face where nothing is, a falling drop while something loads. */
const red: ThemeModule = { Art, EmptyArt, LoaderArt, figure: true };

export default red;
