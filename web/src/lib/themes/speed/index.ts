import type { ThemeModule } from "../contract";
import Art from "./Art.svelte";
import EmptyArt from "./EmptyArt.svelte";
import LoaderArt from "./LoaderArt.svelte";
import "../kitty/black.css";
import "../cover/cover.css";

/** SPEED: everything round on the cover turns behind every page, the dark sleeve by night, the light one by day; the rider's line where nothing is, the big wheel while something loads. */
const speed: ThemeModule = { Art, EmptyArt, LoaderArt, figure: true };

export default speed;
