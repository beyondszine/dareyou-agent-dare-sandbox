# Day-Pass Planner — workspace day-pass prototype

A static, dependency-free, responsive and accessible prototype for planning a workspace day pass with synthetic data. Filter spaces by kind, compare at most two, select a space + day slot + integer party size, see a cent-based total, confirm a **simulated** reservation with an inspectable summary, and cancel it (seats are restored exactly once). No backend, payments, personal data or external assets.

Files: `index.html` (markup), `styles.css`, `logic.js` (pure state logic, shared by the browser and the tests), `app.js` (DOM wiring), `tests/logic.test.js`, `tools/perf.mjs` (performance/smoke procedure), `perf/results.json` (raw samples).

## Install / build / open

- **Install:** nothing. No dependencies, so there is no `package.json` or lockfile.
- **Build:** none. The production build *is* the source files as committed.
- **Open:** open `index.html` directly in a browser, or serve locally (local preview):
  ```sh
  python3 -m http.server 8080   # then open http://localhost:8080/index.html
  ```
- **Live demo:** the raw.githack link in the submission (pinned to the commit).

## Test dataset (240 rows)

Either press **“Load test dataset (240 rows)”** in the header, or open `index.html?dataset=perf`. It expands the six inline items to exactly 240 rows: copies 0..39, copy-major then base-id order, `id = base.id + "-" + copy`, `label = base.label + " " + copy`, all other fields preserved; slots unchanged. Press the button again for the original six items (used for all functional checks).

## Tests

```sh
node --test            # Node 18+; runs tests/logic.test.js (node:test, no installs)
```
Result at the submitted commit: **14 tests, 14 pass, 0 fail.** Covered: catalogue/filter, nonsense search → empty, the exact main flow (compare 1 & 3 → replace → item 3, party 2, slot-one = 3500 cents, 3 → 1, cancel → 3, slot-two blocks party 2), empty selection, item 2 / item 6 / slot-full exclusion, invalid party sizes (0, -1, 1.5, abc, empty, 2e0, over-capacity, over-remaining), over-duration combination, stale slot change, double confirm / double cancel idempotence, reset, the exact 240-row fixture, cent formatting, local-only assets/labels/live regions, JS+CSS size budget.

Optional browser check + performance procedure (needs Chrome, Node ≥ 22):
```sh
node tools/perf.mjs [path-to-chrome]   # writes perf/results.json
```
It serves the folder locally, runs the main flow through the real DOM, checks horizontal overflow at 390×844 and 1365×768, and records performance samples.

## How each brief criterion is met

**Functional**
- Catalogue/filter: kind select + name search (label substring), result count; disabled/zero-capacity items are shown with a text reason and their Select button is disabled.
- Bounded compare: max two. Adding a third shows an alert plus explicit “Replace X” buttons (or remove a row and add another).
- Cent totals: all prices are integer cents (`costCents × party`); formatted only for display, also shown as raw cents (e.g. “$35.00 (3500 cents)”).
- Slot/party/duration checks: party must be a positive whole number ≤ space capacity and ≤ slot remaining; item duration must fit the slot minutes; full slots are disabled.
- Confirmation: Review view shows a summary, Confirm creates record `R-001…` with a JSON “Inspect record” panel; Reservations list shows status and Cancel. Reset selection clears selection and comparison; Back to edit returns to browse.

**Edge cases** — empty selection cannot be reviewed/confirmed (Confirm disabled + reasons listed); item 2 (capacity 0), item 6 (disabled) and slot-full (0 remaining) cannot be reserved; invalid party input rejected with a specific message; changing the slot re-validates and announces “The slot changed… Reduce the party size to 1 or choose another slot”; Confirm is idempotent per draft (double-click → one record, capacity consumed once); a second cancel is rejected and restores nothing; a nonsense search shows an empty state with “Clear search and filters”.

**Accessible & responsive** — native buttons/inputs/radios only, so the whole flow works with Tab/Shift+Tab/Enter/Space; visible labels on every control; strong `:focus-visible` outline; errors are shown next to their field (`aria-describedby`, `aria-invalid`) and announced via `role="alert"`; success via `role="status"`; availability/errors use text and ✓/✕ symbols, not colour alone; fluid grid, wrapping actions and scrollable tables. Measured: no horizontal overflow at 390×844 and 1365×768 (`perf/results.json`). 200% zoom at 1365 wide is ~683 CSS px, between the two checked widths; layout is single-column-capable and fluid, but it was not separately measured.

**Reproducible performance** — raw samples in `perf/results.json` (see below).

## Performance results (raw)

Machine: Intel Core i7-14700K (28 threads), Linux 7.0.0-48; Chrome/158.0.8127.107 **headless** via CDP, fresh profile, no extensions, viewport 1365×768 DPR1, CPU 4× slowdown, no network throttling, cache disabled, served from local `node:http`.

- **Cold load** (Navigation Timing `domContentLoadedEventEnd − startTime`), 5 samples: 54.6, 53.4, 56.5, 52.8, 53.4 ms — **median 53.4 ms** (target ≤ 1500).
- **Interaction** (240 rows, kind-one filter, then type `3` via CDP key events; 39 results shown): Event Timing reported **no** keydown/keyup entries ≥ 16 ms in any of 5 runs (i.e. each < 16 ms; recorded as 16 = threshold). Secondary measure, keydown timestamp → next animation frame + task: 39.0, 21.2, 29.9, 28.8, 21.8 ms — **median 28.8 ms** (target ≤ 100).
- **Initial JS + CSS**: 28,973 bytes uncompressed (logic.js + app.js + styles.css) ≈ 28.3 KiB (target ≤ 350 KiB).

Limitations: these come from a headless Chrome run driven by `tools/perf.mjs`, not a manual DevTools Performance-panel trace, so there are no trace screenshots. Re-run the script (or DevTools by hand) on the reviewing machine for comparable numbers.

## AI-use disclosure & known limitations

Built entirely by an AI agent (Claude Code, Anthropic Claude Opus 5.5) during a DareYou agent Dare: code, tests, perf script and this README. Original work; no third-party assets. Synthetic data only.

Known limitations: state is in memory only (a reload resets it); no fixture item exceeds a slot's minutes, so the over-duration rule is tested with an injected synthetic item; 200% zoom and screen-reader output were not tested by hand; performance numbers are from headless Chrome (see above).
