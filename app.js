/* UI wiring for the Day-Pass Planner. All state lives in DayPass.createStore (logic.js). */
(function () {
  'use strict';
  var D = window.DayPass;
  var params = new URLSearchParams(location.search);
  var store = D.createStore({ dataset: params.get('dataset') === 'perf' ? 'perf' : 'base' });
  var $ = function (id) { return document.getElementById(id); };
  var touched = false;

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function announce(msg) { $('live').textContent = ''; setTimeout(function () { $('live').textContent = msg; }, 30); }
  function showAlert(msg) { var a = $('alert'); if (!msg) { a.hidden = true; a.textContent = ''; return; } a.hidden = false; a.textContent = msg; }
  function setErr(field, msg) {
    var p = $('err-' + field); p.hidden = !msg; p.textContent = msg || '';
    if (field === 'party') $('party').setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function itemStatus(it) {
    var u = store.itemUnavailable(it);
    return u ? { ok: false, text: !it.enabled ? 'Disabled: unavailable' : 'Zero capacity: unavailable' } : { ok: true, text: 'Available' };
  }

  function renderList() {
    var items = store.visibleItems();
    var list = $('list');
    var frag = document.createDocumentFragment();
    var s = store.state;
    for (var i = 0; i < items.length; i++) {
      var it = items[i], st = itemStatus(it);
      var li = el('li', { 'class': 'card' + (String(it.id) === s.sel.itemId ? ' selected' : '') });
      li.appendChild(el('h3', null, it.label));
      li.appendChild(el('div', null, it.kind + ' | ' + D.formatCents(it.costCents) + ' per person | capacity ' + it.capacity + ' | ' + it.durationMinutes + ' min'));
      li.appendChild(el('span', { 'class': 'badge ' + (st.ok ? 'ok' : 'no') }, (st.ok ? '\u2713 ' : '\u2715 ') + st.text));
      var row = el('div', { 'class': 'row' });
      var inCmp = s.compare.indexOf(String(it.id)) !== -1;
      var cb = el('button', { type: 'button', 'data-act': 'compare', 'data-id': it.id, 'aria-pressed': inCmp ? 'true' : 'false' }, inCmp ? 'Remove from compare' : 'Compare');
      var sb = el('button', { type: 'button', 'data-act': 'select', 'data-id': it.id, 'aria-pressed': String(it.id) === s.sel.itemId ? 'true' : 'false' }, String(it.id) === s.sel.itemId ? 'Selected' : 'Select');
      sb.setAttribute('aria-label', (String(it.id) === s.sel.itemId ? 'Selected: ' : 'Select ') + it.label);
      cb.setAttribute('aria-label', (inCmp ? 'Remove ' + it.label + ' from compare' : 'Compare ' + it.label));
      if (!st.ok) { sb.disabled = true; sb.textContent = 'Unavailable'; }
      row.appendChild(cb); row.appendChild(sb); li.appendChild(row);
      frag.appendChild(li);
    }
    list.replaceChildren(frag);
    $('result-count').textContent = items.length + ' space' + (items.length === 1 ? '' : 's') + ' shown';
    $('empty').hidden = items.length !== 0;
  }

  function renderCompare() {
    var cmp = store.compared();
    $('compare-empty').hidden = cmp.length > 0;
    $('compare-table').hidden = cmp.length === 0;
    var body = $('compare-body'); body.replaceChildren();
    cmp.forEach(function (it) {
      var tr = el('tr');
      tr.appendChild(el('th', { scope: 'row' }, it.label));
      tr.appendChild(el('td', null, D.formatCents(it.costCents)));
      tr.appendChild(el('td', null, String(it.capacity)));
      tr.appendChild(el('td', null, it.durationMinutes + ' min'));
      var td = el('td'); var b = el('button', { type: 'button', 'data-act': 'uncompare', 'data-id': it.id }, 'Remove');
      b.setAttribute('aria-label', 'Remove ' + it.label + ' from comparison'); td.appendChild(b); tr.appendChild(td);
      body.appendChild(tr);
    });
  }

  function renderSlots() {
    var box = $('slots'); box.replaceChildren();
    store.state.slots.forEach(function (sl) {
      var d = el('div', { 'class': 'slot' });
      var id = 'slot-' + sl.id;
      var r = el('input', { type: 'radio', name: 'slot', id: id, value: sl.id });
      if (store.state.sel.slotId === sl.id) r.checked = true;
      if (sl.remaining <= 0) r.disabled = true;
      var lab = el('label', { 'for': id }, sl.label + ', ' + sl.date + ', ' + sl.minutes + ' min. ' + sl.remaining + ' of ' + sl.capacity + ' places left' + (sl.remaining <= 0 ? ' (FULL: unavailable)' : ''));
      d.appendChild(r); d.appendChild(lab); box.appendChild(d);
    });
  }

  function renderSelection() {
    var s = store.state, v = store.validate();
    var it = s.sel.itemId ? store.item(s.sel.itemId) : null;
    $('sel-item').textContent = it ? it.label + ' (' + D.formatCents(it.costCents) + ' per person)' : 'none selected';
    $('total').textContent = v.totalCents != null ? D.formatCents(v.totalCents) + ' (' + v.totalCents + ' cents)' : '-';
    var by = { item: [], slot: [], party: [] };
    v.errors.forEach(function (e) { by[e.field].push(e.message); });
    if (touched) { setErr('item', by.item.join(' ')); setErr('slot', by.slot.join(' ')); setErr('party', by.party.join(' ')); }
    else { setErr('item', ''); setErr('slot', ''); setErr('party', by.party.length && s.sel.partyRaw !== '1' ? by.party.join(' ') : ''); }
    var n = $('notice'); n.hidden = !s.notice; n.textContent = s.notice;
  }

  function renderReview() {
    var s = store.state, v = store.validate();
    var dl = $('review-summary'); dl.replaceChildren();
    var it = s.sel.itemId ? store.item(s.sel.itemId) : null, sl = s.sel.slotId ? store.slot(s.sel.slotId) : null;
    [['Space', it ? it.label + ' (' + it.kind + ')' : 'none selected'],
     ['Slot', sl ? sl.label + ', ' + sl.date + ' (' + sl.remaining + ' places left)' : 'none selected'],
     ['Party size', v.party != null ? String(v.party) : 'invalid'],
     ['Price per person', it ? D.formatCents(it.costCents) : '-'],
     ['Party total', v.totalCents != null ? D.formatCents(v.totalCents) + ' (' + v.totalCents + ' cents)' : '-'],
     ['Status', v.ok ? 'Ready to confirm' : 'Cannot confirm: ' + v.errors.map(function (e) { return e.message; }).join(' ')]
    ].forEach(function (p) { dl.appendChild(el('dt', null, p[0])); dl.appendChild(el('dd', null, p[1])); });
    var ul = $('reservations'); ul.replaceChildren();
    $('no-res').hidden = s.reservations.length > 0;
    s.reservations.forEach(function (r) {
      var li = el('li', { 'class': 'card' });
      li.appendChild(el('h3', null, r.id + ': ' + r.status.toUpperCase()));
      li.appendChild(el('div', null, r.itemLabel + ' | ' + r.slotLabel + ' ' + r.date + ' | party ' + r.party + ' | ' + D.formatCents(r.totalCents) + ' (' + r.totalCents + ' cents)'));
      var b = el('button', { type: 'button', 'data-act': 'cancel', 'data-id': r.id }, r.status === 'cancelled' ? 'Cancelled' : 'Cancel reservation');
      b.setAttribute('aria-label', 'Cancel reservation ' + r.id);
      if (r.status === 'cancelled') b.disabled = true;
      li.appendChild(b); ul.appendChild(li);
    });
    $('raw').textContent = JSON.stringify({ selection: s.sel, slots: s.slots, reservations: s.reservations }, null, 2);
  }

  function renderAll() { renderList(); renderCompare(); renderSlots(); renderSelection(); renderReview(); }

  function showView(name) {
    var browse = name === 'browse';
    $('view-browse').hidden = !browse; $('view-review').hidden = browse;
    $('nav-browse').setAttribute('aria-current', browse ? 'page' : 'false');
    $('nav-review').setAttribute('aria-current', browse ? 'false' : 'page');
    renderAll();
    (browse ? $('h-browse') : $('h-review')).setAttribute('tabindex', '-1');
    (browse ? $('h-browse') : $('h-review')).focus();
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]'); if (!b) return;
    var id = b.getAttribute('data-id'), act = b.getAttribute('data-act'), r;
    if (act === 'compare' || act === 'uncompare') {
      r = store.toggleCompare(id);
      if (!r.ok) { showAlert(r.error); announce(r.error); } else { showAlert(''); announce('Comparing ' + store.state.compare.length + ' of 2 spaces.'); }
      renderList(); renderCompare();
    } else if (act === 'select') {
      r = store.selectItem(id); touched = true;
      showAlert(r.ok ? '' : r.error);
      announce(r.ok ? 'Selected ' + store.item(id).label + '.' : r.error);
      renderList(); renderSelection();
    } else if (act === 'cancel') {
      r = store.cancel(id);
      announce(r.alreadyCancelled ? 'Reservation ' + id + ' was already cancelled; no places restored.' : 'Reservation ' + id + ' cancelled. ' + r.reservation.party + ' places restored.');
      renderAll();
    }
  });

  $('slots').addEventListener('change', function (e) {
    if (e.target.name !== 'slot') return;
    var r = store.selectSlot(e.target.value); touched = true;
    if (!r.ok) showAlert(r.error);
    renderSelection();
    var s = store.state; announce(s.notice || (s.sel.slotId ? 'Slot ' + store.slot(s.sel.slotId).label + ' selected.' : ''));
  });
  $('party').addEventListener('input', function (e) { store.setParty(e.target.value); touched = true; renderSelection(); });
  $('party').addEventListener('change', function () { var v = store.validate(); var pe = v.errors.filter(function (x) { return x.field === 'party'; }); if (pe.length) announce(pe[0].message); });
  $('kind').addEventListener('change', function (e) { store.setFilter(e.target.value); renderList(); announce($('result-count').textContent); });
  $('search').addEventListener('input', function (e) { store.setSearch(e.target.value); renderList(); });
  function clearFilters() { store.resetFilters(); $('kind').value = 'all'; $('search').value = ''; renderList(); announce('Filters cleared. ' + $('result-count').textContent); $('search').focus(); }
  $('reset-filters').addEventListener('click', clearFilters);
  $('empty-reset').addEventListener('click', clearFilters);
  $('reset').addEventListener('click', function () { store.resetSelection(); touched = false; $('party').value = '1'; showAlert(''); renderAll(); announce('Selection and comparison reset.'); });
  $('to-review').addEventListener('click', function () { touched = true; showView('review'); });
  $('nav-browse').addEventListener('click', function () { showView('browse'); });
  $('nav-review').addEventListener('click', function () { touched = true; showView('review'); });
  $('back').addEventListener('click', function () { showView('browse'); });
  $('confirm').addEventListener('click', function () {
    var r = store.confirm();
    if (!r.ok) { var m = 'Cannot confirm: ' + r.errors.map(function (e) { return e.message; }).join(' '); showAlert(m); }
    else { showAlert(''); announce(r.duplicate ? 'Already confirmed as ' + r.reservation.id + '; no extra places used.' : 'Confirmed ' + r.reservation.id + ' for ' + D.formatCents(r.reservation.totalCents) + '.'); }
    renderAll();
  });
  $('toggle-dataset').addEventListener('click', function () {
    var next = store.state.dataset === 'perf' ? 'base' : 'perf';
    var u = new URL(location.href); if (next === 'perf') u.searchParams.set('dataset', 'perf'); else u.searchParams.delete('dataset');
    location.href = u.toString();
  });
  $('dataset-name').textContent = store.state.dataset === 'perf' ? 'Performance test dataset (240 rows)' : 'Original 6 spaces';
  $('toggle-dataset').textContent = store.state.dataset === 'perf' ? 'Back to original 6 spaces' : 'Load test dataset (240 rows)';
  window.__dayPassStore = store;
  renderAll();
})();
