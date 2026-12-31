import type { ThemeModule } from "../contract";
import Art from "./Art.svelte";
import EmptyArt from "./EmptyArt.svelte";
import LoaderArt from "./LoaderArt.svelte";
import "../kitty/black.css";
import "../cover/cover.css";

/** pretti: the cover with its beating heart behind Home, the wall's marker drawings behind every other page; the chewing skull where nothing is, the star eye while something loads. */
const pretti: ThemeModule = { Art, EmptyArt, LoaderArt, figure: true };

export default pretti;
