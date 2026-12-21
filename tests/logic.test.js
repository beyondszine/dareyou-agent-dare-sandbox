'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../logic.js');

const root = path.join(__dirname, '..');
const slot = (s, id) => D.findSlot(s, id);

test('catalogue has the six inline items and three slots', () => {
  const s = D.createState();
  assert.equal(s.items.length, 6);
  assert.deepEqual(s.slots.map(x => x.id), ['slot-one', 'slot-two', 'slot-full']);
});

test('filter by kind and search; nonsense search gives empty result', () => {
  const s = D.createState();
  s.filter.kind = 'kind-one';
  assert.deepEqual(D.filterItems(s).map(i => i.id), [1, 3, 5]);
  s.filter.search = 'quiet';
  assert.deepEqual(D.filterItems(s).map(i => i.id), [3]);
  s.filter = { kind: 'all', search: 'zzqx-nonsense' };
  assert.equal(D.filterItems(s).length, 0);
  s.filter = { kind: 'all', search: '' };
  assert.equal(D.filterItems(s).length, 6);
});

test('MAIN FLOW: compare 1 & 3, replace one, select 3 party 2 slot-one = 3500 cents, 3 -> 1, cancel -> 3, slot-two blocks party 2', () => {
  const s = D.createState();
  assert.ok(D.addCompare(s, 1).ok);
  assert.ok(D.addCompare(s, 3).ok);
  assert.equal(D.addCompare(s, 4).ok, false, 'at most two');
  assert.ok(D.replaceCompare(s, 1, 4).ok);
  assert.deepEqual(s.compare, ['4', '3']);

  D.setSelection(s, { itemId: 3, slotId: 'slot-one', party: '2' });
  const v = D.validate(s);
  assert.ok(v.ok, JSON.stringify(v.errors));
  assert.equal(v.totalCents, 3500);
  assert.equal(slot(s, 'slot-one').remaining, 3);
  const c = D.confirm(s);
  assert.ok(c.ok);
  assert.equal(c.reservation.totalCents, 3500);
  assert.equal(slot(s, 'slot-one').remaining, 1);
  assert.ok(D.cancel(s, c.reservation.id).ok);
  assert.equal(slot(s, 'slot-one').remaining, 3);

  const v2 = D.setSelection(s, { slotId: 'slot-two' });
  assert.equal(v2.ok, false);
  assert.ok(v2.errors.some(e => e.field === 'party' && /1 place remaining/.test(e.message)));
  assert.equal(D.confirm(s).ok, false);
  assert.equal(slot(s, 'slot-two').remaining, 1);
});

test('empty selection cannot confirm', () => {
  const s = D.createState();
  const r = D.confirm(s);
  assert.equal(r.ok, false);
  assert.equal(s.reservations.length, 0);
});

test('item 2 (zero capacity), item 6 (disabled), slot-full cannot be reserved', () => {
  for (const [itemId, slotId] of [[2, 'slot-one'], [6, 'slot-one'], [1, 'slot-full']]) {
    const s = D.createState();
    D.setSelection(s, { itemId, slotId, party: '1' });
    assert.equal(D.confirm(s).ok, false, `${itemId}/${slotId}`);
    assert.equal(s.reservations.length, 0);
  }
});

test('party size rejects zero, negative, fractional, nonnumeric, empty and over-capacity', () => {
  for (const bad of ['0', '-1', '1.5', 'abc', '', '2e0', ' ']) {
    assert.equal(D.parseParty(bad).ok, false, `"${bad}"`);
  }
  assert.deepEqual(D.parseParty('2'), { ok: true, value: 2 });
  const s = D.createState();
  D.setSelection(s, { itemId: 5, slotId: 'slot-one', party: '3' }); // capacity 2
  assert.ok(D.validate(s).errors.some(e => /capacity of 2/.test(e.message)));
  D.setSelection(s, { itemId: 1, party: '4' }); // slot-one has 3 remaining
  assert.ok(D.validate(s).errors.some(e => /3 places remaining/.test(e.message)));
});

test('over-duration combination is rejected', () => {
  const s = D.createState();
  s.items.push({ id: 99, kind: 'kind-one', label: 'Long test', enabled: true, capacity: 5, costCents: 100, durationMinutes: 120 });
  D.setSelection(s, { itemId: 99, slotId: 'slot-one', party: '1' });
  const v = D.validate(s);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => /needs 120 minutes/.test(e.message)));
});

test('changing slot invalidates a stale selection and explains the fix', () => {
  const s = D.createState();
  D.setSelection(s, { itemId: 3, slotId: 'slot-one', party: '2' });
  assert.ok(D.validate(s).ok);
  const v = D.setSelection(s, { slotId: 'slot-two' });
  assert.equal(v.stale, true);
  assert.match(v.staleMessage, /slot changed/);
  assert.match(v.staleMessage, /Reduce the party size to 1/);
});

test('double confirm creates one record and consumes capacity once; double cancel restores once', () => {
  const s = D.createState();
  D.setSelection(s, { itemId: 1, slotId: 'slot-one', party: '1' });
  const a = D.confirm(s), b = D.confirm(s);
  assert.ok(a.ok && b.ok && b.duplicate);
  assert.equal(s.reservations.length, 1);
  assert.equal(slot(s, 'slot-one').remaining, 2);
  assert.ok(D.cancel(s, a.reservation.id).ok);
  assert.equal(D.cancel(s, a.reservation.id).ok, false);
  assert.equal(slot(s, 'slot-one').remaining, 3);
});

test('reset clears selection and comparison', () => {
  const s = D.createState();
  D.addCompare(s, 1); D.setSelection(s, { itemId: 1, slotId: 'slot-one', party: '1' });
  D.resetSelection(s);
  assert.deepEqual(s.compare, []);
  assert.equal(D.validate(s).ok, false);
});

test('performance dataset: exactly 240 rows, copy-major then base-id order', () => {
  const rows = D.buildPerfItems();
  assert.equal(rows.length, 240);
  assert.deepEqual(rows.slice(0, 7).map(r => r.id), ['1-0', '2-0', '3-0', '4-0', '5-0', '6-0', '1-1']);
  assert.equal(rows[239].id, '6-39');
  assert.equal(rows[239].label, 'Standing desk 39');
  assert.equal(rows[239].enabled, false);
  assert.equal(rows[8].capacity, D.BASE_ITEMS[2].capacity);
  const s = D.createState('perf');
  assert.equal(s.items.length, 240);
  assert.equal(s.slots.length, 3);
  s.filter = { kind: 'kind-one', search: '3' };
  assert.ok(D.filterItems(s).length > 0);
  assert.ok(D.filterItems(s).every(i => i.kind === 'kind-one' && i.label.includes('3')));
});

test('formatCents converts integer cents for display', () => {
  assert.equal(D.formatCents(3500), '$35.00');
  assert.equal(D.formatCents(1250), '$12.50');
  assert.equal(D.formatCents(5), '$0.05');
});

test('index.html: local assets only, labels, live regions, two views, dataset control', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /name="viewport"/);
  assert.match(html, /role="status"/);
  assert.match(html, /role="alert"/);
  assert.match(html, /id="view-browse"/);
  assert.match(html, /id="view-review"/);
  assert.match(html, /id="dataset-toggle"/);
  assert.match(html, /<label for="party">/);
  assert.match(html, /<label for="search">/);
  assert.match(html, /<label for="kind">/);
  assert.doesNotMatch(html, /(src|href)="(https?:)?\/\//, 'no external assets');
  for (const f of ['logic.js', 'app.js', 'styles.css']) assert.ok(fs.existsSync(path.join(root, f)), f);
});

test('initial JS+CSS stays well under 350 KiB', () => {
  const bytes = ['logic.js', 'app.js', 'styles.css'].reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
  assert.ok(bytes < 350 * 1024, `${bytes} bytes`);
});
