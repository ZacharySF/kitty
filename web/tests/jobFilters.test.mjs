import test from 'node:test';
import assert from 'node:assert/strict';
import { alertName, alertQuery, ANY, chips, hourly, limits, query, sameAlert, stated, told, whoMayApply } from '../src/lib/jobs/filters.ts';

const facts = (over = {}) => ({ pay: '', pay_low: null, pay_high: null, deadline: null, seasons: [], place: '', states: [], years: [], undergrad: false, who: '', field: '', skills: [], majors: [], gpa: null, weeks: null, flags: [], ...over });
const picked = (over) => ({ ...ANY, ...over });

test('only what is set goes into the query, and new jobs go back two weeks unless told otherwise', () => {
  assert.deepEqual(query(ANY, true), { age: '14' });
  assert.deepEqual(query(ANY, false), {});
  assert.deepEqual(query(picked({ age: 0 }), true), { age: '' });
  assert.deepEqual(query(picked({ age: 3 }), false), { age: '3' });
  assert.deepEqual(query(picked({ track: 'cpu', season: ['Summer 2027', 'Fall 2027'], pay: 30, paid: true, named: true, year: ['Freshman'], due: 'week', gpa: 3.2, in: ['TX'], rule: ['citizen'] }), false),
    { track: 'cpu', season: 'Summer 2027|Fall 2027', pay: '30', paid: '1', named: '1', year: 'Freshman', due: 'week', gpa: '3.2', in: 'TX', rule: 'citizen' });
});

test('every filter that is on is a chip that takes itself off', () => {
  const on = picked({ track: 'cpu', age: 7, season: ['Summer 2027', 'Fall 2027'], pay: 30, place: ['remote'], in: ['TX'], rule: ['visa'], extra: ['housing'], due: 'month', gpa: 3.2, named: true });
  const made = chips(on, [{ name: 'cpu', label: 'CPU' }]);
  assert.deepEqual(made.map((one) => one.text), ['CPU', 'Last 7 days', 'Summer 2027', 'Fall 2027', '$30 an hour or more', 'Remote', 'Texas', 'Names a year', 'Closes in 30 days', 'Hide no sponsorship', 'GPA 3.2', 'Housing or relocation help']);
  const fall = made.find((one) => one.text === 'Fall 2027').without;
  assert.deepEqual([fall.season, fall.pay], [['Summer 2027'], 30]);
  assert.equal(made.find((one) => one.text.startsWith('$30')).without.pay, 0);
  assert.deepEqual(chips(ANY, []), []);
  let left = on;
  while (chips(left, []).length) left = chips(left, [])[0].without;
  assert.deepEqual(left, ANY);
});

test('an alert is the search and the filters, asks for undecided jobs that came in since, and never for their age', () => {
  const filters = picked({ age: 7, season: ['Summer 2027'], at: ['Nvidia', 'AMD'] });
  assert.equal(alertName(' chip ', filters, []), '“chip”, Summer 2027, Nvidia, AMD');
  const alert = { name: 'x', search: 'chip', filters, since: '2026-12-27T12:00:00.000Z' };
  assert.deepEqual(alertQuery(alert), { view: 'jobs', state: 'new', search: 'chip', season: 'Summer 2027', at: 'Nvidia|AMD', since: '2026-12-27T12:00:00.000Z' });
  assert.ok(sameAlert(alert, { search: 'chip ', filters: { ...filters, age: null } }));
  assert.ok(!sameAlert(alert, { search: 'chip', filters: { ...filters, at: ['Nvidia'] } }));
});

test('a row says the season, the pay by the hour and where, and what limits who may apply', () => {
  assert.equal(hourly(facts({ pay_low: 28.5, pay_high: 40 })), '$28.50 to $40/hr');
  assert.equal(hourly(facts({ pay_low: 25, pay_high: 25 })), '$25/hr');
  assert.equal(hourly(facts()), '');
  assert.deepEqual(stated(facts({ seasons: ['Summer 2027', 'Fall 2027', 'Spring 2028'], pay_low: 25, pay_high: 25, place: 'hybrid', flags: ['citizen', 'housing'], gpa: 3.5 })), ['Summer 2027', 'Fall 2027', '$25/hr', 'Hybrid', 'U.S. citizens only', '3.5 GPA']);
  assert.deepEqual(stated(facts({ place: 'onsite', flags: ['unpaid', 'visa_no'] })), ['Unpaid', 'No visa sponsorship']);
  assert.deepEqual(limits(facts({ flags: ['citizen', 'us_person', 'visa_no', 'clearance'] })), ['U.S. citizens only', 'Security clearance'], 'only citizens says the rest');
});

test('the open job lists what its posting says and leaves out what it does not', () => {
  assert.deepEqual(told(facts({ years: ['Junior', 'Senior'], seasons: ['Summer 2027'], flags: ['clearance', 'housing', 'part_time', 'visa_yes'], weeks: 12, gpa: 3, majors: ['Physics'], pay: '$30 an hour' })), [
    ['Who can apply', 'Junior and up'], ['Season', 'Summer 2027'], ['Work authorization', 'Security clearance, Says it sponsors visas'], ['Minimum GPA', '3.0'],
    ['Length and extras', 'About 12 weeks, Part-time, Housing or relocation help'], ['Majors named', 'Physics']]);
  assert.deepEqual(told(facts()), []);
  assert.deepEqual(told(facts(), 'Dec 27'), [['Last confirmed open', 'Dec 27']]);
});

test('who may apply is said in the fewest words', () => {
  const said = (years, undergrad = false) => whoMayApply(facts({ years, undergrad }));
  assert.equal(said(['Freshman', 'Sophomore', 'Junior', 'Senior']), 'Any undergraduate year');
  assert.equal(said(['Sophomore', 'Junior', 'Senior']), 'Sophomore and up');
  assert.equal(said(['Junior', 'Senior', "Master's"]), "Junior and up, Master's");
  assert.equal(said(['Sophomore']), 'Sophomore');
  assert.equal(said([], true), 'Undergraduates');
  assert.equal(said([]), '');
  assert.equal(said(['High school', 'Freshman', 'Junior', "Master's", 'PhD', 'MBA']), 'High school, Freshman, Junior and more');
});
