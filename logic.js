/* Day-pass planner: pure, deterministic state logic. Works in the browser (window.DayPass) and in Node (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DayPass = factory();
})(typeof self !== 'undefined' ? self : this, function () {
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

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  /* Exact 240-row performance fixture: copies 0..39, copy-major then base-id order. */
  function perfItems() {
    var out = [];
    for (var copy = 0; copy < 40; copy++) {
      for (var i = 0; i < BASE_ITEMS.length; i++) {
        var b = BASE_ITEMS[i];
        var row = clone(b);
        row.id = b.id + '-' + copy;
        row.label = b.label + ' ' + copy;
        out.push(row);
      }
    }
    return out;
  }

  function formatCents(c) {
    var sign = c < 0 ? '-' : '';
    c = Math.abs(c);
    var e = Math.floor(c / 100), r = c % 100;
    return sign + '\u20AC' + e + '.' + (r < 10 ? '0' : '') + r;
  }

  /* Party size must be a positive whole number written with digits only. */
  function parseParty(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (s === '') return { ok: false, error: 'Enter a party size.' };
    if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, error: 'Party size must be a number.' };
    if (s.indexOf('.') !== -1 && Number(s) % 1 !== 0) return { ok: false, error: 'Party size must be a whole number (no fractions).' };
    var n = Number(s);
    if (n <= 0) return { ok: false, error: 'Party size must be at least 1.' };
    return { ok: true, value: n };
  }

  function createStore(opts) {
    opts = opts || {};
    var s = {
      dataset: opts.dataset === 'perf' ? 'perf' : 'base',
      items: opts.dataset === 'perf' ? perfItems() : clone(BASE_ITEMS),
      slots: clone(BASE_SLOTS),
      filterKind: 'all',
      search: '',
      compare: [],
      sel: { itemId: null, slotId: null, partyRaw: '1' },
      notice: '',
      reservations: [],
      seq: 0,
      lastConfirmedKey: null
    };

    function item(id) { for (var i = 0; i < s.items.length; i++) if (String(s.items[i].id) === String(id)) return s.items[i]; return null; }
    function slot(id) { for (var i = 0; i < s.slots.length; i++) if (s.slots[i].id === id) return s.slots[i]; return null; }

    function itemUnavailable(it) {
      if (!it) return 'Unknown space.';
      if (!it.enabled) return it.label + ' is disabled and cannot be reserved.';
      if (it.capacity <= 0) return it.label + ' has zero capacity and cannot be reserved.';
      return null;
    }
    function slotUnavailable(sl) {
      if (!sl) return 'Unknown slot.';
      if (sl.remaining <= 0) return sl.label + ' (' + sl.date + ') is full: 0 places remain.';
      return null;
    }

    var api = {
      state: s,
      item: item,
      slot: slot,
      itemUnavailable: itemUnavailable,
      slotUnavailable: slotUnavailable,

      setFilter: function (k) { s.filterKind = k || 'all'; },
      setSearch: function (q) { s.search = String(q || ''); },
      visibleItems: function () {
        var q = s.search.trim().toLowerCase();
        var out = [];
        for (var i = 0; i < s.items.length; i++) {
          var it = s.items[i];
          if (s.filterKind !== 'all' && it.kind !== s.filterKind) continue;
          if (q && it.label.toLowerCase().indexOf(q) === -1) continue;
          out.push(it);
        }
        return out;
      },
      resetFilters: function () { s.filterKind = 'all'; s.search = ''; },

      /* Compare holds at most two spaces. */
      toggleCompare: function (id) {
        var key = String(id);
        var idx = s.compare.indexOf(key);
        if (idx !== -1) { s.compare.splice(idx, 1); return { ok: true }; }
        if (s.compare.length >= 2) return { ok: false, error: 'You can compare at most two spaces. Remove or replace one first.' };
        if (!item(id)) return { ok: false, error: 'Unknown space.' };
        s.compare.push(key);
        return { ok: true };
      },
      replaceCompare: function (oldId, newId) {
        var idx = s.compare.indexOf(String(oldId));
        if (idx === -1) return { ok: false, error: 'That space is not being compared.' };
        if (!item(newId)) return { ok: false, error: 'Unknown space.' };
        if (s.compare.indexOf(String(newId)) !== -1) return { ok: false, error: 'That space is already being compared.' };
        s.compare[idx] = String(newId);
        return { ok: true };
      },
      compared: function () { return s.compare.map(item); },

      selectItem: function (id) {
        var err = itemUnavailable(item(id));
        if (err) return { ok: false, error: err };
        s.sel.itemId = String(id);
        s.notice = '';
        return { ok: true };
      },
      /* Changing slot re-validates; a now-invalid selection is flagged as stale with a fix. */
      selectSlot: function (id) {
        var sl = slot(id);
        var err = slotUnavailable(sl);
        if (err) return { ok: false, error: err };
        var prev = s.sel.slotId;
        s.sel.slotId = id;
        s.notice = '';
        if (prev && prev !== id) {
          var v = api.validate();
          if (!v.ok) s.notice = 'Slot changed to ' + sl.label + ': your previous selection is no longer valid. ' + v.errors.map(function (e) { return e.message; }).join(' ');
        }
        return { ok: true };
      },
      setParty: function (raw) { s.sel.partyRaw = String(raw); },

      validate: function () {
        var errors = [];
        var it = s.sel.itemId ? item(s.sel.itemId) : null;
        var sl = s.sel.slotId ? slot(s.sel.slotId) : null;
        if (!it) errors.push({ field: 'item', message: 'Select a space.' });
        else { var e1 = itemUnavailable(it); if (e1) errors.push({ field: 'item', message: e1 }); }
        if (!sl) errors.push({ field: 'slot', message: 'Select a day slot.' });
        else { var e2 = slotUnavailable(sl); if (e2) errors.push({ field: 'slot', message: e2 }); }
        var p = parseParty(s.sel.partyRaw);
        if (!p.ok) errors.push({ field: 'party', message: p.error });
        else {
          if (it && p.value > it.capacity) errors.push({ field: 'party', message: 'Party of ' + p.value + ' exceeds ' + it.label + ' capacity of ' + it.capacity + '. Reduce the party size or choose a larger space.' });
          if (sl && sl.remaining > 0 && p.value > sl.remaining) errors.push({ field: 'party', message: 'Only ' + sl.remaining + ' place' + (sl.remaining === 1 ? ' remains' : 's remain') + ' in ' + sl.label + '. Reduce the party to ' + sl.remaining + ' or pick another slot.' });
        }
        if (it && sl && it.durationMinutes > sl.minutes) errors.push({ field: 'slot', message: it.label + ' needs ' + it.durationMinutes + ' min but ' + sl.label + ' is only ' + sl.minutes + ' min. Pick a longer slot.' });
        var total = (it && p.ok) ? it.costCents * p.value : null;
        return { ok: errors.length === 0, errors: errors, totalCents: total, party: p.ok ? p.value : null };
      },

      /* Idempotent: repeating confirm for the same pending selection returns the same record. */
      confirm: function () {
        var v = api.validate();
        var key = s.sel.itemId + '|' + s.sel.slotId + '|' + s.sel.partyRaw;
        if (s.lastConfirmedKey === key) {
          var prev = s.reservations[s.reservations.length - 1];
          return { ok: true, reservation: prev, duplicate: true };
        }
        if (!v.ok) return { ok: false, errors: v.errors };
        var it = item(s.sel.itemId), sl = slot(s.sel.slotId);
        sl.remaining -= v.party;
        s.seq += 1;
        var r = {
          id: 'R-' + String(s.seq).padStart(3, '0'), status: 'confirmed',
          itemId: it.id, itemLabel: it.label, kind: it.kind,
          slotId: sl.id, slotLabel: sl.label, date: sl.date,
          party: v.party, unitCents: it.costCents, totalCents: v.totalCents
        };
        s.reservations.push(r);
        s.lastConfirmedKey = key;
        return { ok: true, reservation: r, duplicate: false };
      },
      /* Cancelling restores seats exactly once. */
      cancel: function (resId) {
        var r = null;
        for (var i = 0; i < s.reservations.length; i++) if (s.reservations[i].id === resId) r = s.reservations[i];
        if (!r) return { ok: false, error: 'No such reservation.' };
        if (r.status === 'cancelled') return { ok: true, alreadyCancelled: true, reservation: r };
        r.status = 'cancelled';
        slot(r.slotId).remaining += r.party;
        if (s.reservations[s.reservations.length - 1] === r) s.lastConfirmedKey = null;
        return { ok: true, alreadyCancelled: false, reservation: r };
      },
      /* Clears the in-progress selection and comparison (does not touch confirmed reservations). */
      resetSelection: function () {
        s.sel = { itemId: null, slotId: null, partyRaw: '1' };
        s.compare = [];
        s.notice = '';
        s.lastConfirmedKey = null;
      }
    };
    return api;
  }

  return { BASE_ITEMS: BASE_ITEMS, BASE_SLOTS: BASE_SLOTS, perfItems: perfItems, formatCents: formatCents, parseParty: parseParty, createStore: createStore };
});
