// Copies what rika! uses of github.com/kalebtkim/internships (MIT), under the paths it has there: the resume score and the reading
// simulation into web/src/vendor/internships, the reader of postings into src/kitty/vendor/internships.
// Then run `node --test web/tests/resumeScore.test.mjs` and `uv run pytest tests/test_job_facts.py`: they say what an update moves.
//
//   node scripts/vendor-internships.mjs <commit> [a clone to read it from instead of GitHub]
// The commit is one of its main, or of a pull request there that waits to be merged.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = "kalebtkim/internships";
const WEB = join(dirname(fileURLToPath(import.meta.url)), "../web");
const HOME = join(WEB, "src/vendor/internships");
const PYTHON = join(WEB, "../src/kitty/vendor/internships");
const [commit, clone] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(commit ?? "")) throw new Error("Name the whole commit: node scripts/vendor-internships.mjs <40 characters> [clone]");

const HEATMAP = ["heat.ts", "layout.ts", "simulate.ts", "model/reading.json", "model/sections.json", "model/stopwords.json"];
const REVIEWER = ["advice", "asked", "blend", "calibration", "check", "fields", "majors", "onet", "quality", "relevance", "rolegroups", "score", "skills", "suggest", "target", "words"];
const FILES = ["LICENSE", "posting.js", ...HEATMAP.map((name) => `packages/resume-heatmap/src/${name}`), ...REVIEWER.map((name) => `site/reviewer/${name}.js`)];
const NEEDS = "site/reviewer/needs.js";
const READER = "pipeline/extract.py";

/** What is changed here until it is changed there: [file, before, after]. https://github.com/kalebtkim/internships/issues/2 */
const FIXES = [
  ["site/reviewer/skills.js", "Go|Perl|MATLAB|assembly|Verilog)\\b|\\b(?:Python", "Go|Perl|MATLAB|assembly|Verilog)(?!\\w)|\\b(?:Python"],
  ["site/reviewer/skills.js", '"Machine learning": /machine learning|\\bML\\b/', '"Machine learning": /[Mm]achine [Ll]earning|\\bML\\b/'],
  ["site/reviewer/check.js", "  const out = new Set();\n  for (const m of text.matchAll(", `  const out = new Set();
  // The end of a line ends a list too: "Python, Rust" is read as if a comma followed, not the next line's first word.
  const one = new RegExp(pattern.source, pattern.flags.replace("g", ""));
  starts.forEach(([from, id], i) => { if (one.test(text.slice(from, (starts[i + 1]?.[0] ?? text.length) - 1) + ",")) out.add(id); });
  for (const m of text.matchAll(`],
];

async function read(path) {
  if (clone) return execFileSync("git", ["-C", clone, "show", `${commit}:${path}`], { encoding: "utf8", maxBuffer: 1 << 26 });
  const answer = await fetch(`https://raw.githubusercontent.com/${REPO}/${commit}/${path}`);
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer.text();
}
function write(path, text, home = HOME) {
  mkdirSync(dirname(join(home, path)), { recursive: true });
  writeFileSync(join(home, path), text);
}

const texts = Object.fromEntries(await Promise.all([...FILES, NEEDS, READER].map(async (path) => [path, await read(path)])));
for (const [path, before, after] of FIXES) {
  if (texts[path].includes(after)) console.log(`${path}: a fix has arrived there; take it out of FIXES`);
  else if (texts[path].split(before).length !== 2) throw new Error(`${path}: no longer has the text a fix is for`);
  else texts[path] = texts[path].replace(before, () => after);
}
for (const folder of ["packages", "site"]) rmSync(join(HOME, folder), { recursive: true, force: true });
for (const path of FILES) write(path, texts[path]);
writeFileSync(join(WEB, "public/licences/internships-MIT.txt"), texts.LICENSE); // it goes with the built app

// One recruiter's lists, copied from his videos, stay there. The score takes only the names of the roles from this file.
write(NEEDS, texts[NEEDS]);
const { NEEDS: roles } = await import(pathToFileURL(join(HOME, NEEDS)).href);
const names = Object.entries(roles).map(([key, { level, group, name, search }]) => `  ${JSON.stringify(key)}: ${JSON.stringify({ level, group, name, search, videos: 0, needs: null })},\n`);
write(NEEDS, `// The names of the roles in ${REPO}'s ${NEEDS}, without one recruiter's lists (scripts/vendor-internships.mjs).\nexport const NEEDS = {\n${names.join("")}};\n`);

write("SOURCE.txt", `The resume score and the reading simulation of https://github.com/${REPO} (MIT, see LICENSE)
commit ${commit}

Copied by scripts/vendor-internships.mjs, which also names what differs: ${new Set(FIXES.map(([path]) => path)).size} files with a fix proposed there, and
${NEEDS} with the names of the roles only. index.js and index.d.ts are rika!'s.
`);
write("extract.py", texts[READER], PYTHON);
write("LICENSE", texts.LICENSE, PYTHON);
write("SOURCE.txt", `extract.py is ${READER} of https://github.com/${REPO} (MIT, see LICENSE)
commit ${commit}

Copied by scripts/vendor-internships.mjs.
`, PYTHON);
console.log(`${FILES.length + 3} files from ${REPO} at ${commit.slice(0, 7)}`);
