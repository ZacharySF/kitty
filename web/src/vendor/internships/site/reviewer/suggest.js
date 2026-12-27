// Type-ahead for the role menu: which roles a few typed letters mean, best first. No DOM here, so it can be tested alone.

import { subgroup } from "./rolegroups.js";

/** What people type for a role, to the exact names of roles in the menu. */
export const ALIASES = {
  swe: ["Software engineer"], sde: ["Software engineer"], dev: ["Software engineer"], cs: ["Software engineer"],
  frontend: ["Front end"], backend: ["Back end"], fullstack: ["Full stack"], ios: ["Mobile developer"], android: ["Mobile developer"],
  sdet: ["QA and SDET"], qa: ["QA and SDET"], devops: ["DevOps and SRE"], sre: ["DevOps and SRE"],
  infosec: ["Cybersecurity", "Security engineer"], appsec: ["Security engineer"], pentest: ["Penetration tester"], grc: ["Governance, risk and compliance"],
  helpdesk: ["IT support and help desk"], it: ["IT support and help desk", "IT analyst"], sysadmin: ["Systems administrator"], dba: ["Database administrator"],
  rpa: ["Automation and RPA developer"], erp: ["SAP or ERP consultant"], sap: ["SAP or ERP consultant"],
  ml: ["Machine learning engineer", "AI or ML researcher"], ai: ["AI engineer"], nlp: ["NLP or speech scientist"], cv: ["Computer vision engineer"],
  ds: ["Data scientist"], da: ["Data analyst"], de: ["Data engineer"], bi: ["Business intelligence", "Business intelligence engineer"], gis: ["GIS"],
  ee: ["Electrical engineer", "Electrical design engineer"], me: ["Mechanical engineer"], ce: ["Civil engineer"], hw: ["Hardware engineer", "Electronics and hardware"],
  fw: ["Embedded software"], embedded: ["Embedded software"], rtl: ["Silicon and RTL design"], asic: ["Silicon and RTL design"], fpga: ["FPGA engineer"],
  ux: ["UI and UX designer"], ui: ["UI and UX designer"], cad: ["CAD designer or drafter"], hvac: ["HVAC technician", "MEP and HVAC engineer"],
  ba: ["Business analyst"], pm: ["Product manager", "Program manager", "Project manager or coordinator"], tpm: ["Program manager"],
  hr: ["Human resources"], pr: ["Communications and PR"], seo: ["Digital marketing, SEO and paid media"], sdr: ["Sales development"], ae: ["Account executive"],
  csm: ["Customer success"], ib: ["Investment banking and private equity", "Investment banking analyst"], cpa: ["Accountant"], mba: ["MBA"], esg: ["Sustainability and ESG"],
  rn: ["Registered nurse"], lpn: ["Licensed practical nurse"], cna: ["Nursing or home health aide"], np: ["Nurse practitioner or physician assistant"],
  emt: ["EMT or paramedic"], pt: ["Physical, occupational or speech therapy"], ehs: ["Environmental health and safety"], ip: ["Patent and intellectual property"],
};

/** Words that do not make an initial. */
const SMALL = new Set(["and", "or", "of", "the", "for", "in"]);
const lower = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Where each word of a lower case name starts. */
const words = (name) => [...name.matchAll(/[a-z0-9+#.]+/g)].map((m) => ({ at: m.index, text: m[0] }));
const subsequence = (query, text) => { let at = 0; for (const c of text) if (c === query[at] && ++at === query.length) return true; return false; };

/**
 * How well one role answers a query: { tier, at, len } or null. tier 0 an exact name or alias, 1 the name starts with it, 2 every typed word starts a word of the name,
 * 3 the name contains it, 4 the typed letters are initials of the name's words, 5 the field or sub-category matches, 6 the letters appear in order (three or more).
 * at and len mark the matched part of the name, where there is one.
 */
export function rank(query, role) {
  const name = role.name.toLowerCase(), q = lower(query);
  if (!q) return null;
  if (name === q || ALIASES[q]?.some((a) => a.toLowerCase() === name)) return { tier: 0, at: 0, len: name === q ? name.length : 0 };
  if (name.startsWith(q)) return { tier: 1, at: 0, len: q.length };
  const ws = words(name), tokens = q.split(" "), hit = tokens.map((t) => ws.find((w) => w.text.startsWith(t)));
  if (hit.every(Boolean)) return { tier: 2, at: hit[0].at, len: tokens[0].length };
  const found = name.indexOf(q);
  if (found >= 0) return { tier: 3, at: found, len: q.length };
  const initials = ws.filter((w) => !SMALL.has(w.text)).map((w) => w.text[0]).join("");
  if (q.length >= 2 && !q.includes(" ") && initials.startsWith(q)) return { tier: 4, at: 0, len: 0 };
  const where = lower(`${role.group} ${subgroup(role)}`);
  if (tokens.every((t) => words(where).some((w) => w.text.startsWith(t)))) return { tier: 5, at: 0, len: 0 };
  if (q.length >= 3 && !q.includes(" ") && ws.some((w) => w.text[0] === q[0]) && subsequence(q, name.replace(/[^a-z0-9]/g, ""))) return { tier: 6, at: 0, len: 0 };
  return null;
}

/**
 * Every role of one kind of job (`level`, "intern" or "job") that the query could mean, best first. Ties keep the order of `roles` (an object of key -> role) after
 * an earlier match and a shorter name. The loose matches (field, letters in order) only show when nothing matches the name better. Each result: { key, role, tier, at, len }.
 */
export function matches(query, roles, level) {
  const out = [];
  Object.entries(roles).forEach(([key, role], index) => {
    if (level && role.level !== level) return;
    const m = rank(query, role);
    if (m) out.push({ key, role, ...m, index });
  });
  const sorted = out.sort((a, b) => a.tier - b.tier || (a.tier <= 3 ? a.at - b.at : 0) || a.role.name.length - b.role.name.length || a.index - b.index);
  return (sorted[0]?.tier <= 4 ? sorted.filter((m) => m.tier <= 4) : sorted).map(({ index, ...m }) => m);
}

/** The first few matches. */
export const suggest = (query, roles, level, limit = 8) => matches(query, roles, level).slice(0, limit);

/** What to show grey after what was typed: the rest of the top suggestion's name when what was typed starts it, else "". */
export function ghost(typed, top) {
  if (!top || !typed.trim()) return "";
  const name = top.role.name;
  return name.length > typed.length && name.toLowerCase().startsWith(typed.toLowerCase()) ? name.slice(typed.length) : "";
}
