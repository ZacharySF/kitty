import type { ThemeModule } from "../contract";
import Art from "./Art.svelte";
import EmptyArt from "./EmptyArt.svelte";
import LoaderArt from "./LoaderArt.svelte";
import "../kitty/black.css";
import "../cover/cover.css";

/** c: the album's own cover behind every page, a paper doll where nothing is, the mansion's clock while something loads. */
const c: ThemeModule = { Art, EmptyArt, LoaderArt, figure: true };

export default c;
