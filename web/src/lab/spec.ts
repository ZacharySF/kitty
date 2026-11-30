/* The lab's sections, questions and options, with the letters and meanings of
   /tmp/rika-lab/lab-questions.md. Never add, merge, drop or reorder an option here. */

export type Option = { k: string; text: string; shipped?: boolean };
export type Question = { id: string; title: string; about: string; today: string; options: Option[] };
export type Section = { id: string; title: string; questions: Question[] };

export const SECTIONS: Section[] = [
  {
    id: "chat",
    title: "Chat start",
    questions: [
      {
        id: "q1",
        title: "Chat start layout",
        about: "What home looks like when a Chat template opens it.",
        today: "Home's Rika panel as a column beside widgets; no chat start exists.",
        options: [
          { k: "A", shipped: true, text: "Centred hero like rika-learn's Learn page: the question as a Fraunces title, one large field under it, 3 prompt chips below." },
          { k: "B", text: "Greeting near the top, composer pinned to the bottom of the page, prompts as 3–4 small cards just above the composer." },
          { k: "C", text: "Centred chat as in A plus a thin rail on the right that shows Today and Up next as compact lists." },
          { k: "D", text: "The question, then a 2×2 grid of large prompt cards (a prompt and one muted line each), the field under the grid." },
          { k: "E", text: "Command line: one monospace line “rika ›” with a blinking caret, suggestions as a plain list under it (↑↓), no title." },
        ],
      },
      {
        id: "q2",
        title: "After the first message",
        about: "What the chat start becomes once you send something.",
        today: "No chat start: the conversation grows in Rika's column beside the widgets.",
        options: [
          { k: "A", shipped: true, text: "The conversation grows in the same centred column; the field moves to its foot; widgets stay hidden until asked for." },
          { k: "B", text: "Home switches to its normal layout: widgets plus Rika's panel on the template's side, carrying the conversation." },
          { k: "C", text: "The conversation stays centred and the widgets slide in as a narrow rail on the right." },
        ],
      },
      {
        id: "q3",
        title: "Getting to the widgets from a chat start",
        about: "How the widgets come back while home opens on a question.",
        today: "No chat start: the widgets are always on home.",
        options: [
          { k: "A", shipped: true, text: "A “Widgets” text button at the top right toggles the widgets in and out." },
          { k: "B", text: "The widgets sit below the hero; scrolling down reaches them." },
          { k: "C", text: "No button: a keyboard shortcut and Ctrl K only." },
        ],
      },
    ],
  },
  {
    id: "onboarding",
    title: "Onboarding",
    questions: [
      {
        id: "q4",
        title: "The template step's form",
        about: "First run, after modules.",
        today: "No template step; only “What will you use rika! for?” pills that preselect modules.",
        options: [
          { k: "A", shipped: true, text: "“Pick a home”: group chips over a grid of preview cards; the suggested one is marked; Use / Keep this home." },
          { k: "B", text: "A list of template names grouped on the left, one big live preview of the selected template on the right." },
          { k: "C", text: "A carousel of big previews, ←/→ to move (like the theme carousel, Ctrl Y), Enter to use." },
          { k: "D", text: "Three quick questions (what you mostly do, where Rika sits, chat or widgets first), then one suggested template with Use / See others." },
        ],
      },
      {
        id: "q5",
        title: "Where the step sits in the first run",
        about: "The order of the first-run steps.",
        today: "Welcome, then modules, the restart and the tour offer; no template step.",
        options: [
          { k: "A", shipped: true, text: "After modules (and the restart), before the tour offer." },
          { k: "B", text: "It replaces the modules question: picking a template picks its modules." },
          { k: "C", text: "First, right after Welcome / account." },
        ],
      },
    ],
  },
  {
    id: "cards",
    title: "Template cards",
    questions: [
      {
        id: "q6",
        title: "How a template is previewed",
        about: "What each template card shows.",
        today: "Name-only pills in Rika's panel (“Other templates”).",
        options: [
          { k: "A", shipped: true, text: "Wireframe: Rika's column on its side and widgets as labelled blocks, in the template's colours." },
          { k: "B", text: "A scaled-down live render of the real widgets with synthetic data." },
          { k: "C", text: "Abstract blocks only, no words." },
          { k: "D", text: "No picture: name plus its one-line reason." },
        ],
      },
      {
        id: "q7",
        title: "How much of the library shows at once",
        about: "The 41 templates, all at once or a few.",
        today: "Every template as a name-only pill in Rika's panel.",
        options: [
          { k: "A", shipped: true, text: "All 41, filtered by group chip." },
          { k: "B", text: "8 featured, then “More templates”." },
          { k: "C", text: "A search field plus the group chips." },
        ],
      },
    ],
  },
  {
    id: "placement",
    title: "Rika placement",
    questions: [
      {
        id: "q8",
        title: "Moving Rika in edit mode",
        about: "How Rika's panel changes place while editing home.",
        today: "Only a small ⠿ handle at the top of Rika's column drags it; the panel itself is inert; no visible targets.",
        options: [
          { k: "A", shipped: true, text: "A Left / Middle / Right segmented control in the edit bar, and the whole panel drags, with three labelled drop zones while dragging." },
          { k: "B", text: "The segmented control only." },
          { k: "C", text: "Drag the whole panel with drop zones only (no control)." },
          { k: "D", text: "Rika becomes a normal widget: any column, any order, sized like the rest." },
        ],
      },
      {
        id: "q9",
        title: "Places Rika can stand",
        about: "Where Rika's panel may go on home.",
        today: "Left, middle or right, reached by the handle only.",
        options: [
          { k: "A", shipped: true, text: "Left, middle, right." },
          { k: "B", text: "Also Top: full width above the widgets, conversation short and wide." },
          { k: "C", text: "Also Floating: a movable window over home." },
        ],
      },
    ],
  },
  { id: "library", title: "Library", questions: [] },
];

export const question = (id: string): Question => {
  for (const section of SECTIONS) {
    const found = section.questions.find((item) => item.id === id);
    if (found) return found;
  }
  throw new Error(`No question ${id}`);
};
