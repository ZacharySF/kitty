import type { ThemeModule } from "../contract";
import Art from "./Art.svelte";
import EmptyArt from "./EmptyArt.svelte";
import LoaderArt from "./LoaderArt.svelte";
import "../kitty/black.css";
import "../cover/cover.css";

/** half blood: the sun's flames turn and the painted sky drifts behind every page; the girl where nothing is, half sun half moon while something loads. */
const halfblood: ThemeModule = { Art, EmptyArt, LoaderArt, figure: true };

export default halfblood;
