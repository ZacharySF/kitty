import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationBlocks, costLabel, dayTitle, difference, entryKey, holdLeft, holdClock, mergeEntries, mailLine, replyParts, rikaSocketUrl, saysOnlyWhatItDid, sinceLabel, usageReadout, usd, voiceEnabled } from '../src/lib/rika/rika.ts';

test('voice is the voice module with its pack installed: otherwise Rika is text only', () => {
  assert.equal(voiceEnabled({ enabled: ['workspace', 'voice'] }), true);
  assert.equal(voiceEnabled({ enabled: ['workspace', 'voice'], missing: [] }), true);
  assert.equal(voiceEnabled({ enabled: ['workspace', 'voice'], missing: ['voice'] }), false);
  assert.equal(voiceEnabled({ enabled: ['workspace', 'brain'] }), false);
  assert.equal(voiceEnabled({ enabled: [] }), false);
});

test('the stream socket stays on the page origin; only the scheme changes', () => {
  assert.equal(rikaSocketUrl({ protocol: 'http:', host: '127.0.0.1:8980' }), 'ws://127.0.0.1:8980/api/rika/stream');
  assert.equal(rikaSocketUrl({ protocol: 'https:', host: 'rika.local' }), 'wss://rika.local/api/rika/stream');
});

test('history pages and live events merge oldest first with no duplicates; a newer copy replaces the old', () => {
  const user = { kind: 'message', id: 1, role: 'user', text: 'Add a task', created_at: '2026-11-02T10:00:00Z' };
  const reply = { kind: 'message', id: 2, role: 'rika', text: 'Adding', status: 'pending', created_at: '2026-11-02T10:00:01Z' };
  const action = { kind: 'action', id: 2, tool: 'add_task', summary: 'Added a task', reversible: true, status: 'done', message_id: 2, created_at: '2026-11-02T10:00:02Z' };
  const older = { kind: 'message', id: 0, role: 'rika', text: 'Morning', created_at: '2026-11-01T08:00:00Z' };
  const merged = mergeEntries([user, reply], [action, older]);
  assert.deepEqual(merged.map(entryKey), ['message:0', 'message:1', 'message:2', 'action:2']);
  const done = mergeEntries(merged, [{ ...reply, text: 'Added it', status: 'done' }]);
  assert.equal(done.length, 4);
  assert.equal(done.find((entry) => entryKey(entry) === 'message:2').text, 'Added it');
});

test('costs read as dollars; without an estimate there is no cost line', () => {
  assert.equal(costLabel(0.4213), '$0.42');
  assert.equal(costLabel(0.004), 'under $0.01');
  assert.equal(costLabel(0), 'free');
  assert.equal(costLabel(null), '');
  assert.equal(costLabel(undefined), '');
});

import { approveLabel, downloadLabel, planGroups, talkClock } from '../src/lib/rika/rika.ts';
import { HOLD_MS, LATCH_MS, SpaceHold } from '../src/lib/rika/hold.ts';
import { Downsampler, littleEndian, VOICE_RATE } from '../src/lib/rika/mic.ts';

/** A SpaceHold on a fake clock: `advance(ms)` fires what is due. */
function fakeHold() {
  const calls = [];
  let now = 0;
  let timers = [];
  const hold = new SpaceHold(
    { type: () => calls.push('type'), start: () => calls.push('start'), latch: () => calls.push('latch'), stop: () => calls.push('stop') },
    { set: (run, ms) => { const timer = { at: now + ms, run }; timers.push(timer); return timer; }, clear: (timer) => { timers = timers.filter((item) => item !== timer); } },
  );
  /** Runs due timers in time order, each at its own moment, so a timer it sets counts from then. */
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.run();
    }
    now = until;
  };
  return { hold, calls, advance };
}

test('a Space press types its space at once; a hold of at least 0.3 s then listens (taking the space back) and its release sends', () => {
  assert.equal(HOLD_MS, 300);
  const { hold, calls, advance } = fakeHold();
  hold.down(false);
  assert.deepEqual(calls, ['type'], 'the space is typed on the press, not on release');
  advance(299);
  hold.up();
  assert.deepEqual(calls, ['type']);
  hold.down(false);
  advance(300);
  assert.deepEqual(calls, ['type', 'type', 'start']);
  hold.down(true); // auto-repeat while held does nothing
  advance(2000);
  hold.up();
  assert.deepEqual(calls, ['type', 'type', 'start', 'stop']);
  assert.equal(hold.state, 'idle');
});

test('another key pressed while Space is still down is typing: no hold starts', () => {
  const { hold, calls, advance } = fakeHold();
  hold.down(false);
  hold.typing();
  advance(10_000);
  hold.up();
  assert.deepEqual(calls, ['type']);
  assert.equal(hold.state, 'idle');
  // Once listening, other keys do not cancel it.
  hold.down(false);
  advance(300);
  hold.typing();
  hold.up();
  assert.deepEqual(calls, ['type', 'type', 'start', 'stop']);
});

test('a long hold latches into a brain dump that outlasts the release; the next Space ends it', () => {
  const { hold, calls, advance } = fakeHold();
  hold.down(false);
  advance(LATCH_MS);
  assert.deepEqual(calls, ['type', 'start', 'latch']);
  hold.up();
  assert.equal(hold.state, 'latched');
  advance(60_000);
  hold.down(false);
  assert.deepEqual(calls, ['type', 'start', 'latch', 'stop']);
  hold.up();
  assert.equal(hold.state, 'idle');
  hold.adopt(); // a dump started from the drawer ends the same way
  hold.down(false);
  assert.deepEqual(calls.at(-1), 'stop');
});

test('reset forgets a hold without listening or sending anything', () => {
  const { hold, calls, advance } = fakeHold();
  hold.down(false);
  hold.reset();
  advance(10_000);
  hold.up();
  assert.deepEqual(calls, ['type']);
});

test('microphone audio becomes 16 kHz little-endian PCM, across frames of any size', () => {
  const resample = new Downsampler(48_000);
  const second = Float32Array.from({ length: 48_000 }, (_, index) => Math.sin((2 * Math.PI * 440 * index) / 48_000) * 0.5);
  let samples = 0;
  for (let start = 0; start < second.length; start += 4096) samples += resample.push(second.subarray(start, start + 4096)).length;
  assert.ok(Math.abs(samples - VOICE_RATE) <= 1, `${samples} samples`);
  const pcm = new Downsampler(16_000).push(Float32Array.from([0, 0.5, -1, 2]));
  assert.deepEqual([...pcm], [0, 16383, -32768, 32767]);
  assert.deepEqual([...new Uint8Array(littleEndian(Int16Array.from([1, -2])))], [1, 0, 254, 255]);
});

test('a plan groups its items by area in the fixed order and labels its approval', () => {
  const item = (id, area) => ({ id, area, title: id, detail: '', source: '', count: 1, outward: false, question: null, choice: null, result: null });
  const groups = planGroups([item('a', 'agents'), item('t', 'tasks'), item('n', 'notes'), item('t2', 'tasks')]);
  assert.deepEqual(groups.map((group) => [group.area, group.items.map((entry) => entry.id)]), [['notes', ['n']], ['tasks', ['t', 't2']], ['agents', ['a']]]);
  assert.equal(approveLabel(9, 9), 'Approve all 9');
  assert.equal(approveLabel(7, 9), 'Approve 7 of 9');
  assert.equal(talkClock(612.4), '10:12');
  assert.equal(talkClock(3725), '1:02:05');
  assert.equal(downloadLabel(72_608_766, 145_217_532), '50% of 145 MB');
});

const usage = (extra = {}) => ({ tokens_in: 1180, tokens_cached: 960, tokens_out: 64, path: ['find_deck', 'add_card'], signature: 'add-card', remembered: true, shortcut: false, ...extra });

test('a model reply reads tier, remembered path, tokens in (cached), out and cost', () => {
  assert.equal(usageReadout({ tier: 'fast', model: 'demo/fast', cost_usd: 0.0002, usage: usage() }),
    'Fast · remembered path find_deck → add_card · 1,180 in (960 cached) · 64 out · $0.0002');
  // A first-time kind of request has no remembered path; nothing cached prints no cached part.
  assert.equal(usageReadout({ tier: 'standard', model: 'demo/standard', cost_usd: 0.0041, usage: usage({ remembered: false, tokens_in: 6240, tokens_cached: 0, tokens_out: 610 }) }),
    'Standard · 6,240 in · 610 out · $0.0041');
  // No cost reported yet: the tokens still show.
  assert.equal(usageReadout({ tier: 'deep', model: 'demo/deep', cost_usd: null, usage: usage({ remembered: false, tokens_cached: null }) }), 'Deep · 1,180 in · 64 out');
});

test('deterministic and shortcut replies read Direct · path · 0 tokens · $0', () => {
  const direct = { tokens_in: 0, tokens_cached: 0, tokens_out: 0, path: ['move_event'], signature: 'move', remembered: false, shortcut: false };
  assert.equal(usageReadout({ tier: 'fast', model: 'deterministic', cost_usd: null, usage: direct }), 'Direct · move_event · 0 tokens · $0');
  assert.equal(usageReadout({ tier: 'fast', model: 'shortcut', cost_usd: null, usage: { ...direct, path: ['find_deck', 'add_card'], shortcut: true } }),
    'Direct · find_deck → add_card · 0 tokens · $0');
  assert.equal(usageReadout({ tier: 'fast', model: 'deterministic', cost_usd: null, usage: { ...direct, path: [] } }), 'Direct · 0 tokens · $0');
  // Without usage (a user message, an older reply) there is no readout; the morning brief has none either.
  assert.equal(usageReadout({ tier: 'fast', model: 'demo/fast', cost_usd: 0.001, usage: null }), '');
  assert.equal(usageReadout({ tier: 'fast', model: 'brief', cost_usd: 0.0003, usage: usage() }), '');
  assert.equal(usageReadout({ tier: 'fast', model: 'demo', cost_usd: null, usage: direct }), 'Scripted demo reply · 0 tokens · $0');
});

const at = (day, hour = 9) => new Date(2026, 10, day, hour).toISOString();
const NOON = new Date(2026, 10, 14, 12);
const said = (id, text, day = 14, extra = {}) => ({ kind: 'message', id, role: 'rika', text, status: 'done', created_at: at(day), ...extra });
const mail = (id, status = 'draft', day = 14) => ({ kind: 'mail', id, status, to: 'a@example.test', subject: 'Re', body: '', reply_kind: 'thanks', auto: false, send_after: null, sent_at: null, error: null, created_at: at(day) });
const did = (id, message_id, day = 14) => ({ kind: 'action', id, message_id, tool: 'add_task', summary: `did ${id}`, reversible: true, status: 'done', created_at: at(day) });

test('the conversation puts what a turn did under its reply, and drafts beside each other on one card', () => {
  const blocks = conversationBlocks([said('m1', 'Added both'), did('a1', 'm1'), did('a2', 'm1'), mail('d1'), mail('gone', 'discarded'), mail('d2', 'sent'), said('m2', 'Hi'), mail('d3'), did('a3', 'elsewhere')], NOON);
  assert.deepEqual(blocks.map((block) => block.kind), ['message', 'mail', 'message', 'mail', 'actions']);
  assert.deepEqual(blocks[0].actions.map((action) => action.id), ['a1', 'a2']);
  assert.deepEqual(blocks[1].drafts.map((draft) => draft.id), ['d1', 'd2']);
  assert.deepEqual(blocks[2].actions, []);
});

test('a reply that only says the one thing it did is that one line', () => {
  assert.equal(saysOnlyWhatItDid(said('m', 'did a1.'), [did('a1', 'm')]), true);
  assert.equal(saysOnlyWhatItDid(said('m', 'did a1. Anything else?'), [did('a1', 'm')]), false);
  assert.equal(saysOnlyWhatItDid(said('m', 'did a1'), [did('a1', 'm'), did('a2', 'm')]), false);
});

test('a reply that only repeats the question on its card is left out; one that says more stays', () => {
  const ask = (id, message_id) => ({ kind: 'plan', id, plan_kind: 'checkin', message_id, status: 'pending', created_at: at(14), items: [{ id: 'i', question: { text: 'Did you finish it?', choices: ['Done'] } }] });
  assert.deepEqual(conversationBlocks([said('m1', 'Did you finish it?'), ask('p1', 'm1'), said('m2', 'One more: did you finish it?'), ask('p2', 'm2')], NOON).map((block) => block.key), ['plan:p1', 'message:m2', 'plan:p2']);
});

test('days are named once there is more than today; drafts of two days are two cards', () => {
  const blocks = conversationBlocks([said('m1', 'Old', 2), mail('d1', 'draft', 13), mail('d2', 'draft', 14), said('m2', 'New')], NOON);
  assert.deepEqual(blocks.map((block) => (block.kind === 'day' ? block.label : block.key)), [dayTitle(new Date(2026, 10, 2), NOON), 'message:m1', 'Yesterday', 'mail:d1', 'Today', 'mail:d2', 'message:m2']);
  assert.equal(conversationBlocks([said('m1', 'Now')], NOON).length, 1);
  assert.match(dayTitle(new Date(2025, 10, 2), NOON), /2025/);
});

test('how long an agent has been in its state reads in one unit', () => {
  assert.deepEqual([-5, 59_000, 60_000, 59 * 60_000, 90 * 60_000, 30 * 3_600_000, 72 * 3_600_000].map(sinceLabel), ['now', 'now', '1 min', '59 min', '1 h', '1 day', '3 days']);
});

test('readout dollars keep sub-cent precision', () => {
  assert.equal(usd(0), '$0');
  assert.equal(usd(0.0002), '$0.0002');
  assert.equal(usd(0.031), '$0.031');
  assert.equal(usd(0.5), '$0.50');
  assert.equal(usd(1.234), '$1.23');
  assert.equal(usd(0.00002), 'under $0.0001');
  assert.equal(usd(null), '');
});

const draft = (extra = {}) => ({ kind: 'mail', id: 'a'.repeat(32), status: 'scheduled', auto: false, reply_kind: 'scheduling', to: 'Maya Chen <maya@example.test>', subject: 'Re: Onsite', body: 'Hi Maya,\n\nTuesday after 1pm works.\n\nBest,\nAlex', send_after: '2026-11-03T10:00:30.000Z', sent_at: null, error: null, ...extra });

test('a held send counts down to its send time, then nothing is left to undo', () => {
  const at = (iso) => Date.parse(iso);
  assert.equal(holdLeft(draft(), at('2026-11-03T10:00:00.000Z')), 30);
  assert.equal(holdLeft(draft(), at('2026-11-03T10:00:29.400Z')), 1);
  assert.equal(holdLeft(draft(), at('2026-11-03T10:00:31.000Z')), 0);
  assert.equal(holdLeft(draft({ status: 'sent' }), at('2026-11-03T10:00:00.000Z')), 0);
  assert.equal(holdLeft(draft({ send_after: null }), at('2026-11-03T10:00:00.000Z')), 0);
  assert.equal(holdClock(30), '0:30');
  assert.equal(holdClock(125), '2:05');
  assert.equal(holdClock(0), '0:00');
});

test('a mail item names the kind of reply and whether Rika sends it on its own', () => {
  assert.equal(mailLine(draft({ status: 'sent', auto: true, sent_at: '2026-11-03T10:00:30Z' })), 'Auto-sent · scheduling');
  assert.equal(mailLine(draft({ status: 'scheduled', auto: true })), 'Auto-send · scheduling');
  assert.equal(mailLine(draft({ status: 'scheduled', auto: false, reply_kind: 'question' })), 'Reply · question');
});

import { askedAt, otherDate, radioStep } from '../src/lib/rika/rika.ts';

test('another date answers a date question only once it is a whole date, with its time when it has one', () => {
  assert.deepEqual(otherDate('2026-11-20'), { date: '2026-11-20', time: null });
  assert.deepEqual(otherDate('2026-11-20T16:30'), { date: '2026-11-20', time: '16:30' });
  assert.equal(otherDate(''), null);
  assert.equal(otherDate('2026-11'), null);
  assert.equal(otherDate('2026-13-40'), null);
  assert.equal(otherDate('20/11/2026'), null);
});

test('arrow keys walk the date chips and wrap; other keys are left alone', () => {
  assert.equal(radioStep(0, 3, 'ArrowRight'), 1);
  assert.equal(radioStep(2, 3, 'ArrowDown'), 0);
  assert.equal(radioStep(0, 3, 'ArrowLeft'), 2);
  assert.equal(radioStep(1, 3, 'ArrowUp'), 0);
  assert.equal(radioStep(1, 3, 'Home'), 0);
  assert.equal(radioStep(1, 3, 'End'), 2);
  assert.equal(radioStep(1, 3, 'Tab'), null);
  assert.equal(radioStep(0, 0, 'ArrowRight'), null);
});

test('a question sits under the reply that asks it, even when the page stamped that reply late', () => {
  const plan = { id: 'p', plan_kind: 'confirm', created_at: '2026-11-14T10:00:00.100000+00:00' };
  assert.equal(askedAt(plan, { created_at: '2026-11-14T10:00:00.250Z' }), '2026-11-14T10:00:00.251Z');
  assert.equal(askedAt(plan, { created_at: '2026-11-14T10:00:00.050000+00:00' }), plan.created_at);
  assert.equal(askedAt(plan, undefined), plan.created_at);
  assert.equal(askedAt({ ...plan, plan_kind: 'dump' }, { created_at: '2026-11-14T10:00:00.250Z' }), plan.created_at);
  const reply = { kind: 'message', id: 'm', role: 'rika', text: 'Which day?', created_at: '2026-11-14T10:00:00.250Z' };
  const merged = mergeEntries([reply], [{ kind: 'plan', ...plan, created_at: askedAt(plan, reply) }]);
  assert.deepEqual(merged.map(entryKey), ['message:m', 'plan:p']);
});

test('a reply is words and links to files and agent chats; other brackets stay words, and half a link shows its label', () => {
  assert.deepEqual(replyParts('In [plan.md, line 3](file:~/a%20b/plan.md#3) and [Fix it, 24 Dec](chat:omp/01#7).'), [
    { text: 'In ' }, { text: 'plan.md, line 3', link: 'file:~/a%20b/plan.md#3' }, { text: ' and ' }, { text: 'Fix it, 24 Dec', link: 'chat:omp/01#7' }, { text: '.' }]);
  assert.deepEqual(replyParts('a[0] and [web](https://example.test)'), [{ text: 'a[0] and [web](https://example.test)' }]);
  assert.deepEqual(replyParts('See [plan.md](file:~/pl'), [{ text: 'See plan.md' }]);
});

test('an approval to write a file is its lines that come and go; any other is words', () => {
  assert.deepEqual(difference({ tool: 'edit_file', detail: '@@ -1 +1 @@\n-rest\n+run\n@@ -9 +9 @@\n same' }).map((line) => line.kind), ['removed', 'added', 'place', 'same']);
  assert.equal(difference({ tool: 'run_command', detail: '- not a difference' }), null);
});
