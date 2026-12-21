/* Day-pass planner: pure, deterministic state logic (no DOM).
 * Works in the browser (window.DayPass) and in Node (module.exports). */
(function (root) {
  'use strict';

  var BASE_ITEMS = [
    { id: 1, kind: 'kind-one', label: 'Window desk', enabled: true, capacity: 5, costCents: 1250, durationMinutes: 30 },
    { id: 2, kind: 'kind-two', label: 'Shared bench', enabled: true, capacity: 0, costCents: 1500, durationMinutes: 45 },
    { id: 3, kind: 'kind-one', label: 'Quiet pod', enabled: true, capacity: 7, costCents: 1750, durationMinutes: 15 },
    { id: 4, kind: 'kind-two', label: 'Meeting nook', enabled: true, capacity: 8, costCents: 2000, durationMinutes: 30 },
    { id: 5, kind: 'kind-one', label: 'Studio table', enabled: true, capacity: 2, costCents: 2250, durationMinutes: 45 },
    { id: 6, kind: 'kind-two', label: 'Standing desk', enabled: false, capacity: 10, costCents: 2500, durationMinutes: 15 }
  ];

  var BASE_SLOTS = [
    { id: 'slot-one', date: '2027-01-07', label: 'Morning', minutes: 90, capacity: 4, remaining: 3 },
    { id: 'slot-two', date: '2027-01-08', label: 'Afternoon', minutes: 45, capacity: 2, remaining: 1 },
    { id: 'slot-full', date: '2027-01-08', label: 'Evening', minutes: 60, capacity: 2, remaining: 0 }
  ];

  /* Exactly 240 rows: copies 0..39, copy-major then base-id order. */
  function buildPerfItems() {
    var out = [];
    for (var copy = 0; copy < 40; copy++) {
      for (var i = 0; i < BASE_ITEMS.length; i++) {
        var b = BASE_ITEMS[i];
        out.push({
          id: b.id + '-' + copy, kind: b.kind, label: b.label + ' ' + copy, enabled: b.enabled,
          capacity: b.capacity, costCents: b.costCents, durationMinutes: b.durationMinutes
        });
      }
    }
    return out;
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function createState(dataset) {
    return {
      dataset: dataset === 'perf' ? 'perf' : 'base',
      items: dataset === 'perf' ? buildPerfItems() : clone(BASE_ITEMS),
      slots: clone(BASE_SLOTS),
      filter: { kind: 'all', search: '' },
      compare: [],
      selection: { itemId: null, slotId: null, party: '' },
      draftVersion: 0,
      confirmedDraft: -1,
      reservations: [],
      nextReservation: 1,
      message: ''
    };
  }

  function findItem(state, id) {
    for (var i = 0; i < state.items.length; i++) if (String(state.items[i].id) === String(id)) return state.items[i];
    return null;
  }
  function findSlot(state, id) {
    for (var i = 0; i < state.slots.length; i++) if (state.slots[i].id === id) return state.slots[i];
    return null;
  }

  function filterItems(state) {
    var kind = state.filter.kind, q = String(state.filter.search || '').trim().toLowerCase();
    var out = [];
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      if (kind !== 'all' && it.kind !== kind) continue;
      if (q && it.label.toLowerCase().indexOf(q) === -1) continue;
      out.push(it);
    }
    return out;
  }

  function itemUnavailableReason(item) {
    if (!item) return 'Unknown space.';
    if (!item.enabled) return 'Unavailable: this space is disabled.';
    if (item.capacity <= 0) return 'Unavailable: this space has zero capacity.';
    return '';
  }
  function slotUnavailableReason(slot) {
    if (!slot) return 'Unknown slot.';
    if (slot.remaining <= 0) return 'Full: no places remain in this slot.';
    return '';
  }

  /* Compare at most two. Returns {ok, error}. */
  function addCompare(state, id) {
    var key = String(id);
    if (!findItem(state, key)) return { ok: false, error: 'Unknown space.' };
    if (state.compare.indexOf(key) !== -1) return { ok: true, error: '' };
    if (state.compare.length >= 2) return { ok: false, error: 'You can compare at most two spaces. Remove or replace one first.' };
    state.compare.push(key);
    return { ok: true, error: '' };
  }
  function removeCompare(state, id) {
    var i = state.compare.indexOf(String(id));
    if (i !== -1) state.compare.splice(i, 1);
  }
  function replaceCompare(state, oldId, newId) {
    var i = state.compare.indexOf(String(oldId));
    if (i === -1) return { ok: false, error: 'That space is not being compared.' };
    if (!findItem(state, newId)) return { ok: false, error: 'Unknown space.' };
    if (state.compare.indexOf(String(newId)) !== -1) return { ok: false, error: 'That space is already being compared.' };
    state.compare[i] = String(newId);
    return { ok: true, error: '' };
  }

  /* Strict integer parsing for party size: rejects '', '0', '-1', '1.5', 'abc', '2e0'. */
  function parseParty(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (s === '') return { ok: false, error: 'Enter a party size.' };
    if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, error: 'Party size must be a whole number (digits only).' };
    if (s.indexOf('.') !== -1) return { ok: false, error: 'Party size must be a whole number, not a fraction.' };
    var n = parseInt(s, 10);
    if (n <= 0) return { ok: false, error: 'Party size must be at least 1.' };
    return { ok: true, value: n };
  }

  function setSelection(state, patch) {
    var prevSlot = state.selection.slotId;
    if ('itemId' in patch) state.selection.itemId = patch.itemId == null ? null : String(patch.itemId);
    if ('slotId' in patch) state.selection.slotId = patch.slotId || null;
    if ('party' in patch) state.selection.party = patch.party == null ? '' : String(patch.party);
    state.draftVersion++;
    var v = validate(state);
    if ('slotId' in patch && prevSlot && patch.slotId !== prevSlot && !v.ok) {
      v.stale = true;
      v.staleMessage = 'The slot changed, so your previous selection is no longer valid. ' + v.errors.map(function (e) { return e.message; }).join(' ');
    }
    return v;
  }

  /* Validation of the current selection. errors: [{field, message}] */
  function validate(state) {
    var sel = state.selection, errors = [];
    var item = sel.itemId != null ? findItem(state, sel.itemId) : null;
    var slot = sel.slotId ? findSlot(state, sel.slotId) : null;
    if (!item) errors.push({ field: 'item', message: 'Select a space.' });
    else { var ir = itemUnavailableReason(item); if (ir) errors.push({ field: 'item', message: ir + ' Choose another space.' }); }
    if (!slot) errors.push({ field: 'slot', message: 'Select a day slot.' });
    else { var sr = slotUnavailableReason(slot); if (sr) errors.push({ field: 'slot', message: sr + ' Choose another slot.' }); }
    var p = parseParty(sel.party), party = null;
    if (!p.ok) errors.push({ field: 'party', message: p.error });
    else {
      party = p.value;
      if (item && item.capacity > 0 && party > item.capacity)
        errors.push({ field: 'party', message: 'Party of ' + party + ' exceeds this space\'s capacity of ' + item.capacity + '. Reduce the party size to ' + item.capacity + ' or fewer.' });
      if (slot && slot.remaining > 0 && party > slot.remaining)
        errors.push({ field: 'party', message: 'Party of ' + party + ' exceeds the ' + slot.remaining + ' place' + (slot.remaining === 1 ? '' : 's') + ' remaining in ' + slot.label + '. Reduce the party size to ' + slot.remaining + ' or choose another slot.' });
    }
    if (item && slot && item.durationMinutes > slot.minutes)
      errors.push({ field: 'slot', message: item.label + ' needs ' + item.durationMinutes + ' minutes but ' + slot.label + ' is only ' + slot.minutes + ' minutes. Choose a longer slot.' });
    var total = item && party ? item.costCents * party : 0;
    return { ok: errors.length === 0, errors: errors, totalCents: errors.length === 0 ? total : null, party: party };
  }

  /* Idempotent confirm: a given draft can only be confirmed once. */
  function confirm(state) {
    var v = validate(state);
    if (!v.ok) return { ok: false, errors: v.errors, reservation: null };
    if (state.confirmedDraft === state.draftVersion) {
      return { ok: true, duplicate: true, reservation: state.reservations[state.reservations.length - 1] };
    }
    var item = findItem(state, state.selection.itemId), slot = findSlot(state, state.selection.slotId);
    slot.remaining -= v.party;
    var r = {
      id: 'R-' + String(state.nextReservation++).padStart(3, '0'),
      itemId: String(item.id), itemLabel: item.label, slotId: slot.id, slotLabel: slot.label, date: slot.date,
      party: v.party, unitCents: item.costCents, totalCents: v.totalCents, status: 'confirmed'
    };
    state.reservations.push(r);
    state.confirmedDraft = state.draftVersion;
    return { ok: true, duplicate: false, reservation: r };
  }

  /* Idempotent cancel: restores seats exactly once. */
  function cancel(state, reservationId) {
    for (var i = 0; i < state.reservations.length; i++) {
      var r = state.reservations[i];
      if (r.id !== reservationId) continue;
      if (r.status === 'cancelled') return { ok: false, restored: 0, error: 'Reservation ' + r.id + ' is already cancelled.' };
      r.status = 'cancelled';
      findSlot(state, r.slotId).remaining += r.party;
      return { ok: true, restored: r.party };
    }
    return { ok: false, restored: 0, error: 'Unknown reservation.' };
  }

  function resetSelection(state) {
    state.selection = { itemId: null, slotId: null, party: '' };
    state.compare = [];
    state.draftVersion++;
  }

  function formatCents(c) {
    var neg = c < 0; c = Math.abs(c);
    return (neg ? '-' : '') + '$' + Math.floor(c / 100) + '.' + String(c % 100).padStart(2, '0');
  }

  var api = {
    BASE_ITEMS: BASE_ITEMS, BASE_SLOTS: BASE_SLOTS, buildPerfItems: buildPerfItems, createState: createState,
    filterItems: filterItems, findItem: findItem, findSlot: findSlot, addCompare: addCompare, removeCompare: removeCompare,
    replaceCompare: replaceCompare, parseParty: parseParty, setSelection: setSelection, validate: validate,
    confirm: confirm, cancel: cancel, resetSelection: resetSelection, formatCents: formatCents,
    itemUnavailableReason: itemUnavailableReason, slotUnavailableReason: slotUnavailableReason
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DayPass = api;
})(this);
