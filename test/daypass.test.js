// Run with: node --test   (Node 18+; no dependencies)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../logic.js');

test('brief main flow: compare 1 and 3, replace one, item3 x2 in slot-one = 3500 cents, 3 -> 1 -> 3, slot-two blocks party 2', () => {
  const s = D.createStore();
  assert.ok(s.toggleCompare(1).ok);
  assert.ok(s.toggleCompare(3).ok);
  assert.deepEqual(s.state.compare, ['1', '3']);
  const third = s.toggleCompare(4);
  assert.equal(third.ok, false, 'a third comparison is refused');
  assert.ok(s.replaceCompare(1, 4).ok);
  assert.deepEqual(s.compared().map(i => i.id), [4, 3]);
  assert.ok(s.selectItem(3).ok);
  assert.ok(s.selectSlot('slot-one').ok);
  s.setParty('2');
  const v = s.validate();
  assert.ok(v.ok);
  assert.equal(v.totalCents, 3500);
  assert.equal(s.slot('slot-one').remaining, 3);
  const c = s.confirm();
  assert.ok(c.ok);
  assert.equal(c.reservation.totalCents, 3500);
  assert.equal(s.slot('slot-one').remaining, 1);
  assert.ok(s.cancel(c.reservation.id).ok);
  assert.equal(s.slot('slot-one').remaining, 3);
  assert.ok(s.selectSlot('slot-two').ok);
  const v2 = s.validate();
  assert.equal(v2.ok, false);
  assert.match(v2.errors.map(e => e.message).join(' '), /Only 1 place remain/);
});

test('empty selection cannot confirm', () => {
  const s = D.createStore();
  const r = s.confirm();
  assert.equal(r.ok, false);
  assert.equal(s.state.reservations.length, 0);
});

test('zero-capacity item 2, disabled item 6 and full slot cannot be reserved', () => {
  const s = D.createStore();
  assert.equal(s.selectItem(2).ok, false);
  assert.equal(s.selectItem(6).ok, false);
  assert.equal(s.selectSlot('slot-full').ok, false);
  assert.equal(s.state.sel.itemId, null);
  assert.equal(s.state.sel.slotId, null);
});

test('party size rejects zero, negative, fractional, nonnumeric and over-capacity values', () => {
  for (const bad of ['0', '-1', '1.5', 'abc', '', '2e1']) assert.equal(D.parseParty(bad).ok, false, bad);
  assert.deepEqual(D.parseParty(' 3 '), { ok: true, value: 3 });
  const s = D.createStore();
  s.selectItem(5); s.selectSlot('slot-one'); s.setParty('3'); // Studio table capacity 2
  const v = s.validate();
  assert.equal(v.ok, false);
  assert.match(v.errors[0].message, /exceeds Studio table capacity of 2/);
});

test('over-duration combination is rejected (Studio table 45 min vs a shorter slot)', () => {
  const s = D.createStore();
  s.state.slots.push({ id: 'slot-short', date: '2027-01-09', label: 'Short', minutes: 30, capacity: 4, remaining: 4 });
  s.selectItem(5); s.selectSlot('slot-short'); s.setParty('1');
  const v = s.validate();
  assert.equal(v.ok, false);
  assert.match(v.errors.map(e => e.message).join(' '), /needs 45 min/);
});

test('changing slot invalidates a stale selection and explains the fix', () => {
  const s = D.createStore();
  s.selectItem(3); s.selectSlot('slot-one'); s.setParty('3');
  assert.ok(s.validate().ok);
  s.selectSlot('slot-two');
  assert.equal(s.validate().ok, false);
  assert.match(s.state.notice, /no longer valid/);
  assert.match(s.state.notice, /Reduce the party to 1/);
  assert.equal(s.confirm().ok, false);
});

test('double confirm creates one record; double cancel restores once', () => {
  const s = D.createStore();
  s.selectItem(1); s.selectSlot('slot-one'); s.setParty('2');
  const a = s.confirm(), b = s.confirm();
  assert.ok(a.ok && b.ok);
  assert.equal(b.duplicate, true);
  assert.equal(s.state.reservations.length, 1);
  assert.equal(s.slot('slot-one').remaining, 1);
  s.cancel(a.reservation.id);
  const again = s.cancel(a.reservation.id);
  assert.equal(again.alreadyCancelled, true);
  assert.equal(s.slot('slot-one').remaining, 3);
});

test('nonsense search gives empty state; reset restores the list', () => {
  const s = D.createStore();
  s.setSearch('zzqx-nothing');
  assert.equal(s.visibleItems().length, 0);
  s.resetFilters();
  assert.equal(s.visibleItems().length, 6);
});

test('kind filter works', () => {
  const s = D.createStore();
  s.setFilter('kind-one');
  assert.deepEqual(s.visibleItems().map(i => i.id), [1, 3, 5]);
});

test('perf fixture: exactly 240 rows, copy-major then base-id order', () => {
  const rows = D.perfItems();
  assert.equal(rows.length, 240);
  assert.equal(rows[0].id, '1-0'); assert.equal(rows[0].label, 'Window desk 0');
  assert.equal(rows[5].id, '6-0'); assert.equal(rows[6].id, '1-1');
  assert.equal(rows[239].id, '6-39'); assert.equal(rows[239].label, 'Standing desk 39');
  assert.equal(rows[239].enabled, false); assert.equal(rows[1].capacity, 0);
  const s = D.createStore({ dataset: 'perf' });
  s.setFilter('kind-one'); s.setSearch('3');
  assert.ok(s.visibleItems().length > 0);
  assert.ok(s.visibleItems().every(i => i.kind === 'kind-one' && i.label.includes('3')));
});

test('money is integer cents until display', () => {
  assert.equal(D.formatCents(3500), '\u20AC35.00');
  assert.equal(D.formatCents(1250), '\u20AC12.50');
});

test('static page has labels, live regions, both views and no external assets', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const id of ['kind', 'search', 'party']) assert.match(html, new RegExp('<label for="' + id + '"'));
  assert.match(html, /role="status"/); assert.match(html, /role="alert"/);
  assert.match(html, /id="view-browse"/); assert.match(html, /id="view-review"/);
  assert.match(html, /id="reset"/); assert.match(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), /Cancel reservation/);
  assert.doesNotMatch(html, /(src|href)="https?:/);
  const bytes = ['logic.js', 'app.js', 'styles.css'].reduce((n, f) => n + fs.statSync(path.join(__dirname, '..', f)).size, 0);
  assert.ok(bytes < 350 * 1024, 'initial JS+CSS bytes ' + bytes);
});
