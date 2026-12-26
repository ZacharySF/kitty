// Resumes: typing faster than the server answers loses, reorders and overwrites nothing (resume/pen.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Pen } from '../src/lib/resume/pen.ts';

const turn = () => new Promise((done) => setTimeout(done, 0));
const until = async (holds) => {
  for (let i = 0; i < 2000 && !holds(); i++) await turn();
  assert.ok(holds(), 'waited too long');
};

/** A server that answers only when told to, so no test depends on the clock. It remembers the text at each place. */
function server() {
  const texts = {}, calls = [], held = [];
  return {
    texts, calls, held,
    send: (name, given) => new Promise((done, refuse) => {
      const { step } = structuredClone(given);  // what was on the wire, whatever happens to the object later
      calls.push([name, structuredClone(given)]);
      held.push(() => {
        if (step?.value === 'refuse') return refuse(new Error('refused'));
        if (step?.do === 'set') texts[step.at.join('.')] = step.value;
        done({ texts: { ...texts } });
      });
    }),
    async answer() {
      await until(() => held.length);
      held.shift()();
      await turn();
    },
    /** Answer whatever comes until the pen is done. */
    async finish(pen) {
      let done = false;
      pen.settled().then(() => (done = true));
      while (!done) held.length ? held.shift()() : await turn();
    },
  };
}

test('every letter typed while an answer is on its way arrives', async () => {
  const desk = server(), took = [], pen = new Pen(desk.send, { took: (answer) => took.push(answer), delay: 0 });
  let text = '';
  for (const letter of ', on a laptop that nobody else has') {
    text += letter;
    pen.write(['f', 'line'], text, 1);
    await turn();
    if (text.length % 5 === 0 && desk.held.length) desk.held.shift()();
  }
  await desk.finish(pen);
  assert.equal(desk.texts['f.line'], text);
  assert.ok(desk.calls.length < text.length, 'only the newest wording is sent');
  assert.equal(took.at(-1).texts['f.line'], text);
});

test('a place is waiting until the newest wording has been answered', async () => {
  const desk = server(), pen = new Pen(desk.send, { delay: 0 });
  pen.write(['f', 'a'], 'one', 1);
  await until(() => desk.held.length);  // on its way now
  pen.write(['f', 'a'], 'one two', 1);
  assert.equal(pen.waiting(['f', 'a']), true);
  assert.equal(pen.waiting(['f', 'b']), false);
  await desk.answer();  // the first answer is in, the second is not
  assert.equal(desk.texts['f.a'], 'one');
  assert.equal(pen.waiting(['f', 'a']), true);
  await desk.finish(pen);
  assert.equal(pen.waiting(['f', 'a']), false);
  assert.equal(desk.texts['f.a'], 'one two');
});

test('typing in two places and other changes keep their order', async () => {
  const desk = server(), pen = new Pen(desk.send, { delay: 0 });
  pen.write(['f', 'a'], 'x', 1);
  pen.write(['f', 'b'], 'y', 1);
  pen.tell('undo', { id: 1 });
  pen.write(['f', 'a'], 'z', 1);
  await desk.finish(pen);
  assert.deepEqual(desk.calls.map(([name, given]) => given.step?.value ?? name), ['x', 'y', 'undo', 'z']);
});

test('a refusal is told, and what follows still goes out', async () => {
  const desk = server(), refused = [], pen = new Pen(desk.send, { failed: (error) => refused.push(error.message), delay: 0 });
  const answer = pen.tell('do', { step: { do: 'set', at: ['f', 'a'], value: 'refuse' } });
  pen.write(['f', 'a'], 'fine', 1);
  await desk.finish(pen);
  assert.equal(await answer, null);
  assert.deepEqual(refused, ['refused']);
  assert.equal(desk.texts['f.a'], 'fine');
});

test('each change gets its own answer', async () => {
  const desk = server(), pen = new Pen(desk.send, {});
  const both = Promise.all([pen.tell('do', { step: { do: 'set', at: ['a'], value: '1' } }), pen.tell('do', { step: { do: 'set', at: ['b'], value: '2' } })]);
  await desk.finish(pen);
  assert.deepEqual((await both).map((one) => one.texts), [{ a: '1' }, { a: '1', b: '2' }]);
});

test('waiting for an idle pen does not stop it', async () => {
  const desk = server(), pen = new Pen(desk.send, { delay: 0 });
  await pen.settled();
  await pen.settled();
  pen.write(['f', 'a'], 'after a rest', 1);
  await desk.answer();
  assert.equal(desk.texts['f.a'], 'after a rest');
});

test('settled means everything, also what was typed while waiting', async () => {
  const desk = server(), pen = new Pen(desk.send, { delay: 100000 });
  pen.write(['f', 'a'], 'one', 1);
  const done = pen.settled();
  await until(() => desk.held.length);
  pen.write(['f', 'a'], 'two', 1);
  await desk.answer();
  await desk.answer();
  await done;
  assert.equal(desk.texts['f.a'], 'two');
});

test('the newest wording of a place is known before anything is answered', async () => {
  const desk = server(), pen = new Pen(desk.send, { delay: 0 });
  assert.equal(pen.typed(['f', 'a']), undefined);
  pen.write(['f', 'a'], 'one', 1);
  await until(() => desk.held.length);
  pen.write(['f', 'a'], 'one two', 1);
  assert.equal(pen.typed(['f', 'a']), 'one two');
  await desk.finish(pen);
  assert.equal(pen.typed(['f', 'a']), undefined);
});

test('typing without a pause is sent on the way, not only at the end', async () => {
  const desk = server(), pen = new Pen(desk.send, { delay: 15 });
  let text = '';
  for (let i = 0; i < 2000 && !desk.calls.length; i++) {
    pen.write(['f', 'a'], (text += 'x'), 1);
    await turn();
  }
  assert.ok(desk.calls.length, 'nothing was sent while typing went on');
  await desk.finish(pen);
  assert.equal(desk.texts['f.a'], text);
});
