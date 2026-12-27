// What the editor uses of this repository's reviewer. Nothing is copied: the rules are read from site/reviewer and posting.js
// as they are now. tests/test_resume_editor.mjs says when one of these names is gone.
export { verify } from "/repo/posting.js";
export { distinct, mergeFixes, resumeBrief, topActions } from "/repo/site/reviewer/advice.js";
export { BUILT } from "/repo/site/reviewer/asked.js";
export { CALIBRATION } from "/repo/site/reviewer/calibration.js";
export { clarity, degreeFit, habits, mostRead, overall, totals, worth } from "/repo/site/reviewer/check.js";
export { MAJORS } from "/repo/site/reviewer/majors.js";
export { ID as WORK_ID, ROLES as WORK } from "/repo/site/reviewer/onet.js";
export { quality } from "/repo/site/reviewer/quality.js";
export { subgroup, subgroups } from "/repo/site/reviewer/rolegroups.js";
export { askedOf, beats, LISTED_ROLES, requirementsScale, scoreRole, TUNE } from "/repo/site/reviewer/score.js";
export { SKILLS, skillFind } from "/repo/site/reviewer/skills.js";
export { matches } from "/repo/site/reviewer/suggest.js";
export { postingRole, roleField } from "/repo/site/reviewer/target.js";
