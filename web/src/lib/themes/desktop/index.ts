import type { ThemeModule } from "../contract";
import Art from "./Art.svelte";
import "../kitty/black.css";
import "./desktop.css";

/** Your desktop: the colours skwd-theme made of the wallpaper for the terminal, over the wallpaper, as see-through as the terminal. */
const yourDesktop: ThemeModule = { Art };

export default yourDesktop;
