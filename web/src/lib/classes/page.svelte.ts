/**
 * The page of a class's meeting, from the time it is there, black and empty, until something stands on it: `#notes/class`.
 * Nothing of it is stored before that, no page, no class and no slides.
 */
import { api } from "../api";
import type { Slide } from "../ink/slides";
import { createClass, loadClasses } from "../noteClasses";
import { drawn } from "../notes/drawn.svelte";
import { dayOfPage, type DrawnPage } from "../notes/semester";
import { courseIn, sameCourse, type Data } from "./course";
import { before, titleOf, type Meeting } from "./meeting";

const KEY = "kitty.class";
class Standing {
  #meeting = $state.raw<Meeting | null>((() => { try { return JSON.parse(sessionStorage.getItem(KEY)!) as Meeting | null; } catch { return null; } })());
  /** The meeting whose page `#notes/class` is; none any more once it is over and was not chosen again. */
  get meeting() { return this.#meeting; }
  set meeting(next: Meeting | null) {
    this.#meeting = next;
    try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* It stands until the window closes. */ }
  }
}
export const standing = new Standing();

/** Opens the page of a meeting, from wherever he is (App.svelte). */
export const openClassPage = (meeting: Meeting) => window.dispatchEvent(new CustomEvent("kitty:class", { detail: meeting }));

/** The class of a meeting; made now if there is none of this name. */
async function classOf(meeting: Meeting): Promise<number> {
  const classes = await loadClasses(true), code = courseIn(meeting.course);
  return (classes.find((one) => one.id === meeting.subject) ?? classes.find((one) => one.name.toLowerCase() === meeting.course.toLowerCase() || (code && courseIn(one.name) === code)) ?? (await createClass(meeting.course))).id;
}
/** Makes the page, in its class and with its slides. */
export async function makeClassPage<P>(meeting: Meeting, notebook: number, slides: readonly Slide[] = []): Promise<P> {
  const subject_id = await classOf(meeting);
  for (const file of new Set(slides.map((slide) => slide.file))) await api("/notes/slides/keep", { file });
  const notebook_id = notebook || (await api<{ id: number }>("/notes/notebooks", { title: "Notes" })).id;
  return api<P>("/notes/pages", { notebook_id, title: titleOf(meeting), subject_id, meeting: meeting.start });
}

/** The last page of the course with ink on it, lecture or lab. */
export async function lastTime(meeting: Meeting): Promise<DrawnPage | null> {
  if (meeting.subject === null) return null;
  const start = Date.parse(meeting.start), all = await drawn.load(), own = drawn.classes.find((one) => one.id === meeting.subject);
  const classes = own ? sameCourse(own, drawn.classes).map((one) => one.id) : [];
  const pages = all.filter((page) => page.ink > 0 && page.subject_id !== null && classes.includes(page.subject_id) && dayOfPage(page) < start);
  return pages.length ? pages.reduce((a, b) => (dayOfPage(b) >= dayOfPage(a) ? b : a)) : null;
}

export type Found = { file: string; pages: [number, number][] };
const LOOKS = 4000, DAY = 86_400_000;
/**
 * Looks for the slides of a meeting for as long as its page is empty, and tells them once (kitty.core.class_slides says which
 * file it is, if any). Answers with what stops it.
 */
export function watchSlides(meeting: Meeting, found: (slides: Found) => void): () => void {
  let gone = false, timer: ReturnType<typeof setTimeout> | undefined;
  const attached = meeting.attachments.find(({ title, url }) => /\.pdf$/i.test(title) || /\.pdf$/i.test(url.split(/[?#]/)[0]))?.url;
  void (async () => {
    const start = Date.parse(meeting.start), zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    let since = new Date(start - 7 * DAY).toISOString();
    try {
      const data = await api<Data>(`/calendar?${new URLSearchParams({ start: new Date(start - 28 * DAY).toISOString(), end: new Date(start).toISOString(), timezone: zone })}`);
      since = before(meeting, data)?.end ?? since;
    } catch { /* A week, then. */ }
    const query = new URLSearchParams({ course: meeting.course, since });
    if (attached) query.set("attachment", attached);
    while (!gone) {
      const slides = document.hidden ? null : await api<Partial<Found>>(`/notes/slides/class?${query}`).catch(() => null);
      if (gone) return;
      if (slides?.file) return found(slides as Found);
      await new Promise((resolve) => { timer = setTimeout(resolve, LOOKS); });
    }
  })();
  return () => { gone = true; clearTimeout(timer); };
}
