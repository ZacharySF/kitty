import type { Facts } from "../api";

/**
 * What Jobs is narrowed to, by the names of the query (server/src/jobs/facts.rs); an empty list is anything. The filters
 * and the words for what a posting says are those of kalebtkim/internships.
 */
export type Filters = {
  track: string;
  /** Posted within so many days: 0 is any time, null what the list shows by itself. */
  age: number | null;
  season: string[];
  /** Dollars an hour at least. */
  pay: number;
  paid: boolean;
  place: string[];
  in: string[];
  year: string[];
  /** Only postings that name a class year. */
  named: boolean;
  due: string;
  rule: string[];
  gpa: number;
  skill: string[];
  major: string[];
  field: string[];
  extra: string[];
  at: string[];
};
export const ANY: Filters = { track: "", age: null, season: [], pay: 0, paid: false, place: [], in: [], year: [], named: false, due: "", rule: [], gpa: 0, skill: [], major: [], field: [], extra: [], at: [] };
export type ListFilter = "season" | "place" | "in" | "year" | "rule" | "skill" | "major" | "field" | "extra" | "at";

/** New jobs go back this many days unless somebody says otherwise. */
export const FRESH = 14;
export const POSTED: [number, string][] = [[0, "Any time"], [1, "24 hours"], [3, "3 days"], [7, "7 days"], [FRESH, "2 weeks"], [30, "30 days"]];
export const DUE: [string, string][] = [["", "Any"], ["week", "Closes in 7 days"], ["two", "Closes in 14 days"], ["month", "Closes in 30 days"], ["has", "Says a deadline"], ["rolling", "Rolling"]];
export const YEARS = ["Freshman", "Sophomore", "Junior", "Senior"];
const PLACES: Record<string, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };
/** What a person cannot take: said as a filter. */
export const RULES: [string, string][] = [
  ["citizen", "U.S. citizens only"], ["person", "Citizens and green cards only"], ["clear", "Needs a security clearance"], ["visa", "Won't sponsor a visa"], ["sponsor", "Doesn't say it sponsors"],
];
const RULED: Record<string, string> = { citizen: "Hide citizens only", person: "Hide green card needed", clear: "Hide clearance", visa: "Hide no sponsorship", sponsor: "Says it sponsors" };
export const EXTRAS: [string, string][] = [
  ["part", "Part-time"], ["full", "Full-time hours"], ["housing", "Housing or relocation help"], ["return", "Mentions a full-time offer"], ["college", "Open to community college"], ["short", "12 weeks or less"],
  ["long", "Longer than 12 weeks"], ["unpaid", "Unpaid or for credit"],
];
const STATES: Record<string, string> = Object.fromEntries(
  "AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming"
    .split(",").map((one) => [one.slice(0, 2), one.slice(3)]),
);
/** What a value of a list filter is called. */
export const called = (list: ListFilter, value: string): string =>
  ({ place: PLACES[value], in: STATES[value], rule: RULED[value], extra: EXTRAS.find(([name]) => name === value)?.[1] } as Partial<Record<ListFilter, string>>)[list] ?? value;

const LISTS: ListFilter[] = ["season", "place", "in", "year", "rule", "skill", "major", "field", "extra", "at"];

/** `fresh`: the list of new jobs, which goes back two weeks by itself. */
export function query(filters: Filters, fresh: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  const age = filters.age ?? (fresh ? FRESH : 0);
  if (fresh || age) out.age = age ? String(age) : "";
  for (const name of ["track", "due"] as const) if (filters[name]) out[name] = filters[name];
  for (const name of ["pay", "gpa"] as const) if (filters[name]) out[name] = String(filters[name]);
  for (const name of ["paid", "named"] as const) if (filters[name]) out[name] = "1";
  for (const name of LISTS) if (filters[name].length) out[name] = filters[name].join("|");
  return out;
}

/** What is filtered on, in the panel's order, each with the filters that are left without it. */
export function chips(filters: Filters, tracks: { name: string; label: string }[]): { text: string; without: Filters }[] {
  const off = (name: keyof Filters) => ({ ...filters, [name]: ANY[name] });
  const each = (name: ListFilter) => filters[name].map((value) => ({ text: called(name, value), without: { ...filters, [name]: filters[name].filter((one) => one !== value) } }));
  const one = (on: unknown, text: string, name: keyof Filters) => (on ? [{ text, without: off(name) }] : []);
  return [
    ...one(filters.track, tracks.find((track) => track.name === filters.track)?.label ?? filters.track, "track"),
    ...one(filters.age !== null, filters.age ? `Last ${POSTED.find(([days]) => days === filters.age)?.[1] ?? `${filters.age} days`}` : "Any time", "age"),
    ...each("season"),
    ...one(filters.pay, `$${filters.pay} an hour or more`, "pay"), ...one(filters.paid, "Says its pay", "paid"),
    ...each("place"), ...each("in"), ...each("year"), ...one(filters.named, "Names a year", "named"),
    ...one(filters.due, DUE.find(([name]) => name === filters.due)?.[1] ?? "", "due"),
    ...each("rule"), ...one(filters.gpa, `GPA ${filters.gpa}`, "gpa"),
    ...each("skill"), ...each("major"), ...each("field"), ...each("extra"), ...each("at"),
  ];
}

/* ---- what a posting says ---- */

const money = (amount: number): string => `$${Number.isInteger(amount) ? amount.toLocaleString("en-US") : amount.toFixed(2)}`;
export const hourly = ({ pay_low: low, pay_high: high }: Facts): string =>
  low === null || high === null ? "" : `${low === high ? money(low) : `${money(low)} to ${money(high)}`}/hr`;

/** What limits who may apply; "citizens only" says the narrower ones too. */
export function limits({ flags }: Facts): string[] {
  const citizen = flags.includes("citizen");
  return [
    citizen ? "U.S. citizens only" : flags.includes("us_person") && "U.S. persons only",
    flags.includes("visa_no") && !citizen && "No visa sponsorship",
    flags.includes("clearance") && "Security clearance",
  ].filter((one) => typeof one === "string");
}

/** The facts a row of the list has room for. */
export const stated = (facts: Facts): string[] => [
  ...facts.seasons.slice(0, 2), hourly(facts) || (facts.flags.includes("unpaid") ? "Unpaid" : ""), facts.place === "onsite" ? "" : PLACES[facts.place] ?? "",
  ...limits(facts), facts.gpa ? `${facts.gpa.toFixed(1)} GPA` : "",
].filter(Boolean);

export function whoMayApply({ years, undergrad }: Facts): string {
  const from = YEARS.findIndex((_, at) => YEARS.slice(at).every((year) => years.includes(year)));
  const only = YEARS.filter((year) => years.includes(year));
  // A run that ends with seniors: "Sophomore and up".
  const run = from >= 0 && from < 3 && only.length === 4 - from;
  const out = [
    ...years.filter((year) => year === "High school"),
    ...(run ? [from ? `${YEARS[from]} and up` : "Any undergraduate year"] : only),
    ...(!only.length && undergrad ? ["Undergraduates"] : []),
    ...years.filter((year) => year !== "High school" && !YEARS.includes(year)),
  ];
  return out.length > 4 ? `${out.slice(0, 3).join(", ")} and more` : out.join(", ");
}

/** What else the open job lists, by its name: its pay and deadline stand at the top. */
export function told(facts: Facts, seen = ""): [string, string][] {
  const extras = EXTRAS.filter(([name]) => !["short", "long"].includes(name) && facts.flags.includes({ part: "part_time", full: "full_time", return: "return_offer", college: "community_college" }[name] ?? name)).map(([, label]) => label);
  return ([
    ["Who can apply", whoMayApply(facts)], ["Season", facts.seasons.join(", ")], ["Work authorization", [...limits(facts), facts.flags.includes("visa_yes") && "Says it sponsors visas"].filter(Boolean).join(", ")],
    ["Minimum GPA", facts.gpa?.toFixed(1) ?? ""], ["Length and extras", [facts.weeks && `About ${facts.weeks} weeks`, ...extras, facts.flags.includes("rolling") && "Rolling admission"].filter(Boolean).join(", ")],
    ["Majors named", facts.majors.join(", ")], ["Last confirmed open", seen],
  ] as [string, string][]).filter(([, text]) => text);
}

/* ---- alerts ---- */

/** Filters somebody wants to hear about: a notification says when a new job passes them. */
export type JobAlert = {
  name: string;
  search: string;
  filters: Filters;
  /** What came in after this was not looked at yet. */
  since: string;
};
type Asked = Pick<JobAlert, "search" | "filters">;
export const alertName = (search: string, filters: Filters, tracks: { name: string; label: string }[]): string =>
  [search.trim() && `“${search.trim()}”`, ...chips({ ...filters, age: null }, tracks).map((one) => one.text)].filter(Boolean).join(", ");
export const alertQuery = ({ search, filters, since }: JobAlert): Record<string, string> => ({ view: "jobs", state: "new", ...(search.trim() ? { search: search.trim() } : {}), ...query({ ...filters, age: null }, false), since });
/** New jobs have no age worth asking for, so it does not tell two alerts apart. */
export const sameAlert = (a: Asked, b: Asked): boolean => {
  const said = ({ search, filters }: Asked) => JSON.stringify([search.trim(), { ...ANY, ...filters, age: null }]);
  return said(a) === said(b);
};
