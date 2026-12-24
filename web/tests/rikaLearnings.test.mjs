import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenceJobs, learningNote, skillLine, topSkills } from '../src/lib/rika/learnings.ts';

const item = (id, kind, text, detail = {}, extra = {}) =>
  ({ id, kind, key: text, text, weight: 1, evidence: [], detail, pinned: false, created_at: 't', updated_at: 't', ...extra });

test('each learning says what it is in a few words', () => {
  assert.deepEqual([
    item(1, 'posting_skill', 'Python', { postings: 27 }), item(2, 'posting_pattern', 'Summer 2027', { facet: 'season', postings: 1 }),
    item(3, 'resume_edit', 'Lead with the result', { accepted: 2, rejected: 1 }), item(4, 'resume_edit', 'Drop the article', { accepted: 0, rejected: 2 }),
    item(5, 'note', 'Remote first'),
  ].map(learningNote), ['Skill in 27 postings', 'Season in 1 posting', 'Edit you keep', 'Edit you turn down', 'Note']);
});

test('the Workshop strip takes the first skills', () => {
  const items = [item(2, 'posting_pattern', 'Summer 2027'), item(1, 'posting_skill', 'Python'), item(6, 'posting_skill', 'SQL')];
  assert.deepEqual(topSkills(items, 1).map((x) => x.text), ['Python']);
});

test('a skill line says postings, skips and facts', () => {
  assert.equal(skillLine(item(1, 'posting_skill', 'Python', { postings: 1, against: 0, fact: true })), '1 posting · confirmed fact');
  assert.equal(skillLine(item(1, 'posting_skill', 'SQL', { postings: 3, against: 2, fact: false })), '3 postings · 2 skipped · no confirmed fact');
});

test('evidence names the posting jobs that still exist, never proposals', () => {
  const jobs = { 4: { title: 'Engineer', company: 'Synthetic' }, 9: { title: 'Intern', company: '' } };
  assert.deepEqual(evidenceJobs(item(1, 'posting_skill', 'Python', {}, { evidence: [4, 7, 9] }), jobs),
    [{ id: 4, label: 'Engineer · Synthetic' }, { id: 9, label: 'Intern' }]);
  assert.deepEqual(evidenceJobs(item(3, 'resume_edit', 'x', {}, { evidence: ['4'] }), jobs), []);
});
