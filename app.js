/* DOM wiring for the Day-Pass Planner. All state lives in logic.js (DayPass). */
(function () {
  'use strict';
  var D = window.DayPass;
  var params = new URLSearchParams(location.search);
  var state = D.createState(params.get('dataset') === 'perf' ? 'perf' : 'base');
  var pendingCompare = null; // id waiting to replace a comparison choice
  var view = 'browse';
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function say(msg) { $('status').textContent = ''; setTimeout(function () { $('status').textContent = msg; }, 10); }
  function alertMsg(msg) { $('alert').textContent = msg || ''; }

  function availability(item) {
    var r = D.itemUnavailableReason(item);
    return r ? '<span class="badge no">✕ ' + esc(r) + '</span>' : '<span class="badge ok">✓ Available</span>';
  }

  function renderItems() {
    var list = D.filterItems(state);
    $('result-count').textContent = list.length + ' of ' + state.items.length + ' spaces shown';
    $('empty').hidden = list.length !== 0;
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var it = list[i], id = esc(it.id), unavailable = !!D.itemUnavailableReason(it);
      var inCmp = state.compare.indexOf(String(it.id)) !== -1;
      var selected = String(state.selection.itemId) === String(it.id);
      html += '<li class="item' + (selected ? ' selected' : '') + '" data-id="' + id + '">' +
        '<h4>' + esc(it.label) + (selected ? ' <span class="badge sel">★ Selected</span>' : '') + '</h4>' +
        '<p class="meta">' + esc(it.kind) + ' · ' + D.formatCents(it.costCents) + ' per person · capacity ' + it.capacity + ' · ' + it.durationMinutes + ' min</p>' +
        '<p>' + availability(it) + '</p>' +
        '<div class="actions">' +
        '<button type="button" data-act="compare" data-id="' + id + '" aria-pressed="' + inCmp + '">' + (inCmp ? 'Comparing' : 'Compare') + '<span class="sr-only"> ' + esc(it.label) + '</span></button>' +
        '<button type="button" data-act="select" data-id="' + id + '"' + (unavailable ? ' disabled' : '') + '>' + (selected ? 'Selected' : 'Select') + '<span class="sr-only"> ' + esc(it.label) + '</span></button>' +
        '</div></li>';
    }
    $('items').innerHTML = html;
  }

  function renderCompare() {
    var ids = state.compare, html = '';
    if (!ids.length) html = '<p class="muted">Use “Compare” on up to two spaces.</p>';
    else {
      html += '<div class="table-wrap"><table><caption class="sr-only">Compared spaces</caption><thead><tr><th scope="col">Space</th><th scope="col">Price / person</th><th scope="col">Capacity</th><th scope="col">Minutes</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead><tbody>';
      ids.forEach(function (id) {
        var it = D.findItem(state, id);
        html += '<tr><th scope="row">' + esc(it.label) + '</th><td>' + D.formatCents(it.costCents) + '</td><td>' + it.capacity + '</td><td>' + it.durationMinutes + '</td><td>' + availability(it) + '</td>' +
          '<td><button type="button" data-act="uncompare" data-id="' + esc(id) + '">Remove<span class="sr-only"> ' + esc(it.label) + '</span></button></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    if (pendingCompare != null) {
      var p = D.findItem(state, pendingCompare);
      html += '<div class="replace"><p>Comparison is full. Replace one choice with <strong>' + esc(p.label) + '</strong>?</p><div class="actions">';
      ids.forEach(function (id) {
        html += '<button type="button" data-act="replace" data-id="' + esc(id) + '">Replace ' + esc(D.findItem(state, id).label) + '</button>';
      });
      html += '<button type="button" data-act="replace-cancel">Keep current</button></div></div>';
    }
    $('compare-body').innerHTML = html;
  }

  function renderSlots() {
    var html = '', rows = '';
    state.slots.forEach(function (s) {
      var full = s.remaining <= 0, checked = state.selection.slotId === s.id;
      html += '<div class="radio"><input type="radio" name="slot" id="slot-' + s.id + '" value="' + s.id + '"' + (checked ? ' checked' : '') + (full ? ' disabled' : '') + '>' +
        '<label for="slot-' + s.id + '">' + esc(s.label) + ' — ' + s.date + ' · ' + s.minutes + ' min · ' +
        (full ? '<span class="badge no">✕ Full (0 places)</span>' : '<span class="badge ok">✓ ' + s.remaining + ' of ' + s.capacity + ' places left</span>') + '</label></div>';
      rows += '<tr><th scope="row">' + esc(s.label) + ' (' + s.id + ')</th><td>' + s.date + '</td><td>' + s.minutes + '</td><td data-slot-remaining="' + s.id + '">' + s.remaining + ' / ' + s.capacity + (full ? ' (full)' : '') + '</td></tr>';
    });
    $('slots').innerHTML = html;
    $('slot-table').tBodies[0].innerHTML = rows;
  }

  var touched = false;
  function renderSelection() {
    var sel = state.selection, it = sel.itemId != null ? D.findItem(state, sel.itemId) : null;
    $('sel-item').textContent = it ? it.label + ' (' + it.kind + ', ' + D.formatCents(it.costCents) + ' per person, capacity ' + it.capacity + ')' : 'None selected — use “Select” on a space above.';
    if (document.activeElement !== $('party')) $('party').value = sel.party;
    var v = D.validate(state);
    ['item', 'slot', 'party'].forEach(function (f) {
      var msgs = v.errors.filter(function (e) { return e.field === f; }).map(function (e) { return e.message; });
      var show = touched && msgs.length > 0, el = $('err-' + f);
      el.hidden = !show; el.textContent = show ? '⚠ ' + msgs.join(' ') : '';
      if (f === 'party') $('party').setAttribute('aria-invalid', show ? 'true' : 'false');
    });
    $('total').textContent = v.ok ? D.formatCents(v.totalCents) + ' (' + v.totalCents + ' cents)' : '— (complete a valid selection)';
    $('total').setAttribute('data-cents', v.ok ? v.totalCents : '');
  }

  function renderReview() {
    var v = D.validate(state), sel = state.selection;
    var last = state.reservations[state.reservations.length - 1];
    var done = state.confirmedDraft === state.draftVersion && last;
    var html = '';
    if (done) {
      html += '<p class="ok-msg">✓ Reservation <strong>' + last.id + '</strong> ' + (last.status === 'cancelled' ? 'was cancelled.' : 'is confirmed (simulated).') + '</p>' + summary(last) +
        '<details open><summary>Inspect record (JSON)</summary><pre id="record">' + esc(JSON.stringify(last, null, 2)) + '</pre></details>';
      if (last.status === 'confirmed') html += '<button type="button" data-act="cancel-res" data-id="' + last.id + '">Cancel reservation ' + last.id + '</button>';
    } else if (!v.ok) {
      html += '<p class="err">⚠ Cannot confirm yet:</p><ul class="err">' + v.errors.map(function (e) { return '<li>' + esc(e.message) + '</li>'; }).join('') + '</ul><p>Use “Back to edit” to fix the selection.</p>';
    } else {
      var it = D.findItem(state, sel.itemId), s = D.findSlot(state, sel.slotId);
      html += summary({ itemLabel: it.label, slotLabel: s.label, date: s.date, party: v.party, unitCents: it.costCents, totalCents: v.totalCents }) +
        '<p class="muted">After confirming, ' + s.label + ' will have ' + (s.remaining - v.party) + ' place(s) left (now ' + s.remaining + ').</p>';
    }
    $('review-body').innerHTML = html;
    $('confirm').disabled = !v.ok || !!done;
  }
  function summary(r) {
    return '<dl class="summary"><dt>Space</dt><dd>' + esc(r.itemLabel) + '</dd><dt>Slot</dt><dd>' + esc(r.slotLabel) + ' — ' + r.date + '</dd>' +
      '<dt>Party</dt><dd>' + r.party + '</dd><dt>Price per person</dt><dd>' + D.formatCents(r.unitCents) + '</dd>' +
      '<dt>Total</dt><dd><strong data-cents="' + r.totalCents + '">' + D.formatCents(r.totalCents) + ' (' + r.totalCents + ' cents)</strong></dd></dl>';
  }

  function renderReservations() {
    if (!state.reservations.length) { $('reservations').innerHTML = '<p class="muted">No reservations yet.</p>'; return; }
    $('reservations').innerHTML = '<ul class="res">' + state.reservations.map(function (r) {
      return '<li><strong>' + r.id + '</strong> · ' + esc(r.itemLabel) + ' · ' + esc(r.slotLabel) + ' ' + r.date + ' · party ' + r.party + ' · ' + D.formatCents(r.totalCents) +
        ' · <span class="badge ' + (r.status === 'confirmed' ? 'ok">✓ Confirmed' : 'no">✕ Cancelled') + '</span> ' +
        '<button type="button" data-act="cancel-res" data-id="' + r.id + '"' + (r.status === 'cancelled' ? ' aria-disabled="true"' : '') + '>Cancel ' + r.id + '</button></li>';
    }).join('') + '</ul>';
  }

  function renderView() {
    $('view-browse').hidden = view !== 'browse';
    $('view-review').hidden = view !== 'review';
    $('tab-browse').setAttribute('aria-pressed', String(view === 'browse'));
    $('tab-review').setAttribute('aria-pressed', String(view === 'review'));
  }

  function render() {
    $('dataset-label').textContent = state.dataset === 'perf' ? 'Dataset: TEST 240 rows' : 'Dataset: original 6 spaces';
    $('dataset-toggle').textContent = state.dataset === 'perf' ? 'Back to original 6 spaces' : 'Load test dataset (240 rows)';
    renderView(); renderItems(); renderCompare(); renderSlots(); renderSelection(); renderReview(); renderReservations();
  }

  function goto(v) { view = v; render(); if (v === 'review') $('review-h').focus(); }

  // ---- events
  $('kind').addEventListener('change', function () { state.filter.kind = this.value; renderItems(); });
  $('search').addEventListener('input', function () { state.filter.search = this.value; renderItems(); });
  function clearFilters() {
    state.filter = { kind: 'all', search: '' }; $('kind').value = 'all'; $('search').value = '';
    renderItems(); say('Filters cleared.'); $('search').focus();
  }
  $('clear-filters').addEventListener('click', clearFilters);
  $('empty-reset').addEventListener('click', clearFilters);

  $('dataset-toggle').addEventListener('click', function () {
    var next = state.dataset === 'perf' ? 'base' : 'perf';
    state = D.createState(next); pendingCompare = null; touched = false; alertMsg('');
    $('kind').value = 'all'; $('search').value = '';
    var u = new URL(location.href); if (next === 'perf') u.searchParams.set('dataset', 'perf'); else u.searchParams.delete('dataset');
    history.replaceState(null, '', u);
    render(); say(next === 'perf' ? 'Test dataset with 240 rows loaded.' : 'Original six spaces loaded.');
  });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]'); if (!b) return;
    var id = b.getAttribute('data-id'), act = b.getAttribute('data-act');
    if (act === 'compare') {
      if (state.compare.indexOf(id) !== -1) { D.removeCompare(state, id); say('Removed from comparison.'); }
      else {
        var r = D.addCompare(state, id);
        if (!r.ok) { pendingCompare = id; alertMsg(r.error); }
        else { pendingCompare = null; alertMsg(''); say(D.findItem(state, id).label + ' added to comparison.'); }
      }
      renderItems(); renderCompare();
      if (pendingCompare) { var first = $('compare-body').querySelector('[data-act="replace"]'); if (first) first.focus(); }
      else { var again = $('items').querySelector('[data-act="compare"][data-id="' + CSS.escape(id) + '"]'); if (again) again.focus(); }
    } else if (act === 'uncompare') {
      D.removeCompare(state, id); renderItems(); renderCompare(); say('Removed from comparison.'); $('compare-h').scrollIntoView({ block: 'nearest' });
    } else if (act === 'replace') {
      var rr = D.replaceCompare(state, id, pendingCompare); alertMsg(rr.ok ? '' : rr.error);
      if (rr.ok) say('Replaced ' + D.findItem(state, id).label + ' with ' + D.findItem(state, pendingCompare).label + '.');
      pendingCompare = null; renderItems(); renderCompare();
    } else if (act === 'replace-cancel') {
      pendingCompare = null; alertMsg(''); renderCompare();
    } else if (act === 'select') {
      D.setSelection(state, { itemId: id }); alertMsg('');
      render(); say(D.findItem(state, id).label + ' selected. Now choose a slot and party size.');
      $('party').focus();
    } else if (act === 'cancel-res') {
      var c = D.cancel(state, id);
      if (c.ok) { alertMsg(''); say('Reservation ' + id + ' cancelled. ' + c.restored + ' place(s) restored.'); }
      else alertMsg(c.error);
      render();
    }
  });

  $('slots').addEventListener('change', function (e) {
    if (e.target.name !== 'slot') return;
    var v = D.setSelection(state, { slotId: e.target.value });
    if (v.stale) { touched = true; alertMsg(v.staleMessage); } else alertMsg('');
    renderSelection(); renderReview(); renderItems();
    var s = D.findSlot(state, e.target.value); say('Slot ' + s.label + ' selected, ' + s.remaining + ' place(s) left.');
  });
  $('party').addEventListener('input', function () {
    D.setSelection(state, { party: this.value }); touched = true; renderSelection(); renderReview();
  });
  $('party').addEventListener('blur', function () { touched = true; renderSelection(); });

  $('to-review').addEventListener('click', function () {
    touched = true; renderSelection();
    var v = D.validate(state);
    if (!v.ok) { alertMsg('Cannot review yet: ' + v.errors.map(function (x) { return x.message; }).join(' ')); var f = v.errors[0].field; (f === 'party' ? $('party') : f === 'slot' ? ($('slots').querySelector('input:not([disabled])')) : $('items').querySelector('[data-act="select"]:not([disabled])') || $('search')).focus(); return; }
    alertMsg(''); goto('review');
  });
  $('reset').addEventListener('click', function () {
    D.resetSelection(state); pendingCompare = null; touched = false; alertMsg(''); render(); say('Selection and comparison reset.');
  });
  $('tab-browse').addEventListener('click', function () { goto('browse'); });
  $('tab-review').addEventListener('click', function () { goto('review'); });
  $('back').addEventListener('click', function () { goto('browse'); $('party').focus(); });
  $('confirm').addEventListener('click', function () {
    var r = D.confirm(state);
    if (!r.ok) { alertMsg('Cannot confirm: ' + r.errors.map(function (x) { return x.message; }).join(' ')); renderReview(); return; }
    alertMsg('');
    if (!r.duplicate) say('Reservation ' + r.reservation.id + ' confirmed for ' + D.formatCents(r.reservation.totalCents) + '.');
    render();
    var cbtn = $('review-body').querySelector('[data-act="cancel-res"]'); if (cbtn) cbtn.focus();
  });

  if (state.dataset === 'perf') { /* URL-activated test dataset */ }
  render();
  window.__dayPassState = function () { return state; };
})();
