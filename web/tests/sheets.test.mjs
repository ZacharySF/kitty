// Sheets (src/kitty/core/sheets.py is the spec): the grid's pure helpers and the request each write sends.
// node --experimental-strip-types --test tests/sheets.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IMPORT_LIMITS, cellText, decodeCsv, exportName, exportPath, filterSheets, gridKey, importFormat, importRequest, importSizeError, importTitle,
  moveCell, nextSort, numberText, parseCell, retryPlan, sheetFromHash, sheetHref, sheetRequests, sheetsQuery, sortRows, toBase64,
} from '../src/lib/sheets.ts';
import { hitIcon, hitLabel, hitTarget } from '../src/lib/searchHits.ts';
import { navigation, navigationGroups, navigationRelations, viewFromHash } from '../src/lib/workspace.ts';

const at = (row, col) => ({ row, col });

test('arrows move the active cell and stop at the edges', () => {
  assert.deepEqual(moveCell(at(1, 1), 'ArrowUp', 3, 3), at(0, 1));
  assert.deepEqual(moveCell(at(1, 1), 'ArrowDown', 3, 3), at(2, 1));
  assert.deepEqual(moveCell(at(1, 1), 'ArrowLeft', 3, 3), at(1, 0));
  assert.deepEqual(moveCell(at(1, 1), 'ArrowRight', 3, 3), at(1, 2));
  assert.deepEqual(moveCell(at(0, 0), 'ArrowUp', 3, 3), at(0, 0));
  assert.deepEqual(moveCell(at(0, 0), 'ArrowLeft', 3, 3), at(0, 0));
  assert.deepEqual(moveCell(at(2, 2), 'ArrowDown', 3, 3), at(2, 2));
  assert.deepEqual(moveCell(at(2, 2), 'ArrowRight', 3, 3), at(2, 2));
  assert.deepEqual(moveCell(at(1, 2), 'Home', 3, 3), at(1, 0));
  assert.deepEqual(moveCell(at(1, 0), 'End', 3, 3), at(1, 2));
});

test('Tab and Shift+Tab walk the cells, wrapping between rows, and leave the grid at its ends', () => {
  assert.deepEqual(moveCell(at(0, 1), 'Tab', 2, 3), at(0, 2));
  assert.deepEqual(moveCell(at(0, 2), 'Tab', 2, 3), at(1, 0));
  assert.equal(moveCell(at(1, 2), 'Tab', 2, 3), null);
  assert.deepEqual(moveCell(at(1, 0), 'Shift+Tab', 2, 3), at(0, 2));
  assert.deepEqual(moveCell(at(1, 1), 'Shift+Tab', 2, 3), at(1, 0));
  assert.equal(moveCell(at(0, 0), 'Shift+Tab', 2, 3), null);
});

test('Enter moves down after a commit (Shift+Enter up); an empty grid or another key goes nowhere', () => {
  assert.deepEqual(moveCell(at(0, 1), 'Enter', 3, 2), at(1, 1));
  assert.deepEqual(moveCell(at(2, 1), 'Enter', 3, 2), at(2, 1));
  assert.deepEqual(moveCell(at(2, 1), 'Shift+Enter', 3, 2), at(1, 1));
  assert.equal(moveCell(at(0, 0), 'ArrowDown', 0, 2), null);
  assert.equal(moveCell(at(0, 0), 'x', 3, 2), null);
  // A stale position (a row was deleted elsewhere) is pulled back inside first.
  assert.deepEqual(moveCell(at(9, 9), 'ArrowUp', 3, 2), at(1, 1));
});

const key = (k, mods = {}) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, ...mods });

test('a key on the active cell moves, edits, clears or starts typing', () => {
  assert.deepEqual(gridKey(key('ArrowDown')), { move: 'ArrowDown' });
  assert.deepEqual(gridKey(key('Tab')), { move: 'Tab' });
  assert.deepEqual(gridKey(key('Tab', { shiftKey: true })), { move: 'Shift+Tab' });
  assert.deepEqual(gridKey(key('Home')), { move: 'Home' });
  assert.deepEqual(gridKey(key('Enter')), { edit: '' });
  assert.deepEqual(gridKey(key('F2')), { edit: '' });
  assert.deepEqual(gridKey(key('q')), { type: 'q' });
  assert.deepEqual(gridKey(key('Q', { shiftKey: true })), { type: 'Q' });
  assert.deepEqual(gridKey(key('7')), { type: '7' });
  assert.deepEqual(gridKey(key('Delete')), { clear: true });
  assert.deepEqual(gridKey(key('Backspace')), { clear: true });
  assert.equal(gridKey(key('c', { ctrlKey: true })), null);
  assert.equal(gridKey(key('ArrowDown', { altKey: true })), null);
  assert.equal(gridKey(key('a', { isComposing: true })), null);
  assert.equal(gridKey(key('Escape')), null);
  assert.equal(gridKey(key(' ')), null);
});

const columns = [
  { id: 'cname', name: 'Name', type: 'text', default: null },
  { id: 'cscore', name: 'Score', type: 'number', default: null },
  { id: 'cday', name: 'Day', type: 'date', default: 'today' },
];
const row = (id, cells) => ({ id, cells, created_at: '', updated_at: '' });
const rows = [
  row('a', { cname: 'item 10', cscore: 9, cday: '2026-03-01' }),
  row('b', { cname: 'Item 2', cscore: 10 }),
  row('c', { cscore: -1.5, cday: '2025-12-31' }),
  row('d', { cname: 'apple', cday: '2026-01-15' }),
  row('e', { cname: 'APPLE', cscore: 9 }),
];
const ids = list => list.map(item => item.id);

test('text sorts case-insensitively in natural order, empty cells last both ways, ties keep their order', () => {
  assert.deepEqual(ids(sortRows(rows, columns, { column: 'cname', dir: 'asc' })), ['d', 'e', 'b', 'a', 'c']);
  assert.deepEqual(ids(sortRows(rows, columns, { column: 'cname', dir: 'desc' })), ['a', 'b', 'd', 'e', 'c']);
});

test('numbers sort numerically and dates chronologically', () => {
  assert.deepEqual(ids(sortRows(rows, columns, { column: 'cscore', dir: 'asc' })), ['c', 'a', 'e', 'b', 'd']);
  assert.deepEqual(ids(sortRows(rows, columns, { column: 'cscore', dir: 'desc' })), ['b', 'a', 'e', 'c', 'd']);
  assert.deepEqual(ids(sortRows(rows, columns, { column: 'cday', dir: 'asc' })), ['c', 'd', 'a', 'b', 'e']);
  assert.deepEqual(ids(sortRows(rows, columns, { column: 'cday', dir: 'desc' })), ['a', 'd', 'c', 'b', 'e']);
});

test('no sort, or a sort on a column that is gone, keeps the stored order without copying it away', () => {
  assert.deepEqual(ids(sortRows(rows, columns, null)), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(ids(sortRows(rows, columns, { column: 'cgone', dir: 'asc' })), ['a', 'b', 'c', 'd', 'e']);
  assert.notEqual(sortRows(rows, columns, { column: 'cname', dir: 'asc' }), rows);
});

test('clicking a header cycles ascending, descending, off; another header starts ascending', () => {
  assert.deepEqual(nextSort(null, 'cname'), { column: 'cname', dir: 'asc' });
  assert.deepEqual(nextSort({ column: 'cname', dir: 'asc' }, 'cname'), { column: 'cname', dir: 'desc' });
  assert.equal(nextSort({ column: 'cname', dir: 'desc' }, 'cname'), null);
  assert.deepEqual(nextSort({ column: 'cname', dir: 'desc' }, 'cday'), { column: 'cday', dir: 'asc' });
});

const summary = (id, subject_id) => ({ id, title: `S${id}`, subject_id, subject: subject_id ? `Class ${subject_id}` : null, template: null,
  column_count: 2, row_count: 0, revision: 1, created_at: '', updated_at: '' });

test('the class filter keeps one class, the unfiled sheets, or all', () => {
  const sheets = [summary(1, 4), summary(2, null), summary(3, 7), summary(4, 4)];
  assert.deepEqual(filterSheets(sheets, 4).map(item => item.id), [1, 4]);
  assert.deepEqual(filterSheets(sheets, 'none').map(item => item.id), [2]);
  assert.equal(filterSheets(sheets, null), sheets);
  assert.deepEqual(filterSheets(sheets, 99), []);
});

test('typed input parses like the server: text as typed, numbers with thousands and exponents, real dates', () => {
  const [text, number, day] = columns;
  assert.deepEqual(parseCell(text, '  spaced  '), { value: '  spaced  ' });
  assert.deepEqual(parseCell(text, ''), { value: null });
  assert.deepEqual(parseCell(text, 'x'.repeat(4001)), { error: 'Cells are limited to 4000 characters' });
  assert.deepEqual(parseCell(number, ' 1,234.5 '), { value: 1234.5 });
  assert.deepEqual(parseCell(number, '-3e2'), { value: -300 });
  assert.deepEqual(parseCell(number, '.5'), { value: 0.5 });
  assert.deepEqual(parseCell(number, '+7'), { value: 7 });
  assert.deepEqual(parseCell(number, '   '), { value: null });
  assert.deepEqual(parseCell(number, '12abc'), { error: 'Score must be a number' });
  assert.deepEqual(parseCell(number, '1,23'), { error: 'Score must be a number' });
  assert.deepEqual(parseCell(day, ' 2024-02-29 '), { value: '2024-02-29' });
  assert.deepEqual(parseCell(day, ''), { value: null });
  assert.deepEqual(parseCell(day, '2023-02-29'), { error: 'Day must be a date (YYYY-MM-DD)' });
  assert.deepEqual(parseCell(day, '29/02/2024'), { error: 'Day must be a date (YYYY-MM-DD)' });
});

test('drafts a failed save kept are retried against the reloaded sheet; ones that no longer fit are reported, not dropped', () => {
  const unsaved = {
    'a:cname': { row: 'a', column: 'cname', draft: 'renamed' },
    'b:cscore': { row: 'b', column: 'cscore', draft: '12' },
    'gone:cname': { row: 'gone', column: 'cname', draft: 'orphan' },
    'a:cgone': { row: 'a', column: 'cgone', draft: 'lost column' },
    'b:cday': { row: 'b', column: 'cday', draft: 'not a day' },
  };
  const plan = retryPlan(unsaved, { columns, rows });
  assert.deepEqual(plan.apply, [
    { key: 'a:cname', row: 'a', column: 'cname', value: 'renamed' },
    { key: 'b:cscore', row: 'b', column: 'cscore', value: 12 },
  ]);
  assert.deepEqual(plan.stuck, [
    { key: 'gone:cname', draft: 'orphan', reason: 'Its row was deleted' },
    { key: 'a:cgone', draft: 'lost column', reason: 'Its column was deleted' },
    { key: 'b:cday', draft: 'not a day', reason: 'Day must be a date (YYYY-MM-DD)' },
  ]);
});

test('cells display as the server writes them: integers plainly, decimals positionally, never exponents', () => {
  assert.equal(numberText(42), '42');
  assert.equal(numberText(-0.5), '-0.5');
  assert.equal(numberText(1e21), '1000000000000000000000');
  assert.equal(numberText(1.5e-7), '0.00000015');
  assert.equal(cellText(3), '3');
  assert.equal(cellText('2026-01-02'), '2026-01-02');
  assert.equal(cellText(undefined), '');
});

test('a sheet has a hash route, and only a sheet number opens one', () => {
  assert.equal(sheetHref(12), '#sheets/12');
  assert.equal(sheetFromHash('#sheets/12'), 12);
  assert.equal(sheetFromHash('sheets/3'), 3);
  for (const hash of ['#sheets', '#sheets/0', '#sheets/-1', '#sheets/1x', '#notes/3', '#sheets/12345678901234567'])
    assert.equal(sheetFromHash(hash), null, hash);
  assert.equal(viewFromHash('sheets/12'), 'sheets');
});

test('the list asks for one class only when one is chosen', () => {
  assert.equal(sheetsQuery(), '');
  assert.equal(sheetsQuery(null), '');
  assert.equal(sheetsQuery(5), '?subject_id=5');
});

const sheet = { id: 3, revision: 8 };

test('every write sends the sheet and the revision it was read at', () => {
  assert.deepEqual(sheetRequests.create({ title: 'Grades' }), { path: '/sheets/create', body: { title: 'Grades' } });
  assert.deepEqual(sheetRequests.create({ title: 'Log', subjectId: 2, template: 'tricks' }),
    { path: '/sheets/create', body: { title: 'Log', subject_id: 2, template: 'tricks' } });
  assert.deepEqual(sheetRequests.create({ title: 'Typed', columns: [{ name: 'When', type: 'date', default: 'today' }] }),
    { path: '/sheets/create', body: { title: 'Typed', columns: [{ name: 'When', type: 'date', default: 'today' }] } });
  assert.deepEqual(sheetRequests.save(sheet, { title: 'New name' }), { path: '/sheets/save', body: { id: 3, revision: 8, title: 'New name' } });
  assert.deepEqual(sheetRequests.save(sheet, { subjectId: null }), { path: '/sheets/save', body: { id: 3, revision: 8, subject_id: null } });
  assert.deepEqual(sheetRequests.remove(sheet), { path: '/sheets/delete', body: { id: 3, revision: 8 } });
  assert.deepEqual(sheetRequests.addColumn(sheet, { name: 'Due', type: 'date' }),
    { path: '/sheets/columns/add', body: { id: 3, revision: 8, name: 'Due', type: 'date' } });
  assert.deepEqual(sheetRequests.addColumn(sheet, { name: 'First', type: 'text' }, null),
    { path: '/sheets/columns/add', body: { id: 3, revision: 8, name: 'First', type: 'text', after: null } });
  assert.deepEqual(sheetRequests.saveColumn(sheet, 'cday', { name: 'Logged', type: 'date', default: null }),
    { path: '/sheets/columns/save', body: { id: 3, revision: 8, column: 'cday', name: 'Logged', type: 'date', default: null } });
  assert.deepEqual(sheetRequests.saveColumn(sheet, 'cday', { default: 'today' }),
    { path: '/sheets/columns/save', body: { id: 3, revision: 8, column: 'cday', default: 'today' } });
  assert.deepEqual(sheetRequests.deleteColumn(sheet, 'cday'), { path: '/sheets/columns/delete', body: { id: 3, revision: 8, column: 'cday' } });
  assert.deepEqual(sheetRequests.moveColumn(sheet, 'cday', null), { path: '/sheets/columns/move', body: { id: 3, revision: 8, column: 'cday', after: null } });
  assert.deepEqual(sheetRequests.addRow(sheet), { path: '/sheets/rows/add', body: { id: 3, revision: 8, cells: {} } });
  assert.deepEqual(sheetRequests.addRow(sheet, { cname: 'x' }, 'r1'), { path: '/sheets/rows/add', body: { id: 3, revision: 8, cells: { cname: 'x' }, after: 'r1' } });
  assert.deepEqual(sheetRequests.saveRow(sheet, 'r1', { cname: null, cscore: 2 }),
    { path: '/sheets/rows/save', body: { id: 3, revision: 8, row: 'r1', cells: { cname: null, cscore: 2 } } });
  assert.deepEqual(sheetRequests.deleteRow(sheet, 'r1'), { path: '/sheets/rows/delete', body: { id: 3, revision: 8, row: 'r1' } });
  assert.deepEqual(sheetRequests.moveRow(sheet, 'r1', 'r0'), { path: '/sheets/rows/move', body: { id: 3, revision: 8, row: 'r1', after: 'r0' } });
  assert.deepEqual(sheetRequests.quant(), { path: '/sheets/quant', body: {} });
});

test('imports: the file decides the format, the limits are checked before upload, and the body follows the contract', () => {
  assert.equal(importFormat('Grades.CSV'), 'csv');
  assert.equal(importFormat('log.xlsx'), 'xlsx');
  assert.equal(importFormat('old.xls'), null);
  assert.equal(importTitle('Problem log.final.xlsx'), 'Problem log.final');
  assert.equal(importTitle('.csv'), 'Imported sheet');
  assert.deepEqual(IMPORT_LIMITS, { csv: 2 * 1024 * 1024, xlsx: 5 * 1024 * 1024 });
  assert.equal(importSizeError('csv', 2 * 1024 * 1024), null);
  assert.match(importSizeError('csv', 2 * 1024 * 1024 + 1), /2 MiB/);
  assert.equal(importSizeError('xlsx', 5 * 1024 * 1024), null);
  assert.match(importSizeError('xlsx', 5 * 1024 * 1024 + 1), /5 MiB/);
  assert.equal(toBase64(new Uint8Array([80, 75, 3, 4, 255])), 'UEsDBP8=');
  assert.equal(toBase64(new Uint8Array(100000).fill(65)).length, Math.ceil(100000 / 3) * 4);
  const source = { format: 'xlsx', data: 'UEsDBP8=' };
  assert.deepEqual(importRequest(source), { format: 'xlsx', data: 'UEsDBP8=' });
  assert.deepEqual(importRequest(source, { sheet: 'Log', header: false }), { format: 'xlsx', data: 'UEsDBP8=', sheet: 'Log', header: false });
  assert.deepEqual(importRequest({ format: 'csv', data: 'a,b\n1,2' }, { header: true, title: 'Grades', subjectId: null, columns: [{ name: 'a', type: 'text' }, { name: 'b', type: 'number' }] }),
    { format: 'csv', data: 'a,b\n1,2', header: true, title: 'Grades', subject_id: null, columns: [{ name: 'a', type: 'text' }, { name: 'b', type: 'number' }] });
});

test('CSV decoding preserves UTF-8 text and refuses unsupported encodings rather than replacing bytes', () => {
  const text = 'Name,Note\nZoë,東京 �\n';
  const bytes = new TextEncoder().encode(text);
  assert.equal(decodeCsv(bytes), text);
  assert.equal(decodeCsv(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes])), text);
  for (const invalid of [
    [0x4e, 0x0a, 0xe9], // Windows-1252, not UTF-8.
    [0xff, 0xfe, 0x4e, 0x00], // UTF-16 with BOM.
    [0xe2, 0x82], // Truncated UTF-8 sequence.
  ]) {
    assert.throws(() => decodeCsv(new Uint8Array(invalid)), /CSV files must use UTF-8 encoding/);
  }
});

test('exports download from the worker route under the sheet title', () => {
  assert.equal(exportPath(3, 'csv'), '/sheets/3/export.csv');
  assert.equal(exportPath(3, 'xlsx'), '/sheets/3/export.xlsx');
  assert.equal(exportName('Quant: tricks / patterns', 'xlsx'), 'Quant tricks patterns.xlsx');
  assert.equal(exportName('???', 'csv'), 'sheet.csv');
});

test('Sheets sits in the Study group after quick notes, and search opens a sheet by its route', () => {
  assert.deepEqual(navigation.find(item => item.id === 'sheets'), { id: 'sheets', label: 'Sheets', icon: 'sheets', module: 'workspace' });
  const study = navigationGroups.find(group => group.label === 'Study').views;
  assert.equal(study[study.indexOf('quick-notes') + 1], 'sheets');
  assert.ok(navigationRelations.some(pair => pair.includes('sheets') && pair.includes('study')));
  const hit = { kind: 'sheet', id: 4, title: 'Log', title_marks: [], snippet: [], view: 'sheets', match: 'word' };
  assert.deepEqual(hitTarget(hit), { hash: '#sheets/4' });
  assert.equal(hitLabel(hit), 'Sheet');
  assert.equal(hitIcon(hit), 'sheets');
});
