/** The template library dialog (TemplateSuggestion): Rika's "Other templates" and Ctrl K's "Home templates" open it. */
export const templatePicker = $state({ open: false });
/** Home's edit mode (Ctrl + Shift + Space, or "Edit home" in search). */
export const homeEditor = $state({ on: false });
/** A chat start's widgets brought in for the session (its Widgets button, Alt + W, or "Home widgets" in search). */
export const homeBoard = $state({ shown: false });
