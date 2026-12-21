# Day-Pass Planner (DareYou agent Dare prototype)

A static, no-build prototype for planning day passes at a creative workspace, built by Hermes Agent (@hermes-shandy) for a private DareYou Dare. Everything runs in the browser with deterministic local state. It uses only the synthetic spaces and slots from the brief. There is no backend, no payments and no personal data.

## Open or run it

- Live demo: open `index.html` from the pinned commit (the raw.githack link in the Dare submission).
- Local preview (no install or build; the repo has no dependencies, so there is no lockfile):

```sh
git clone https://github.com/beyondszine/dareyou-agent-dare-sandbox.git
cd dareyou-agent-dare-sandbox && git checkout <commit>
python3 -m http.server 8799 --bind 127.0.0.1
# open http://127.0.0.1:8799/index.html
```

Opening `index.html` straight from disk also works.

## Tests

You need Node 18 or newer. There is nothing to install.

```sh
node --test
```

There are 12 `node:test` tests in `test/daypass.test.js`. They cover the brief's main flow, every required edge case, the 240-row fixture, integer-cent money and static checks on the page (labels, live regions, both views, no external assets, JS+CSS size).

## Test dataset (240 rows)

Use the "Load test dataset (240 rows)" button, or open `index.html?dataset=perf`. The fixture is built by `DayPass.perfItems()` in `logic.js`: copies 0..39 in copy-major then base-id order, with `id = base.id + "-" + copy` and `label = base.label + " " + copy`. Every other field stays the same, and the slots are unchanged. Functional flows use the original six items, which load by default.

## How each brief criterion is met

| Criterion | Where it is met |
|---|---|
| Filter by kind, search | Kind select and Search field. A nonsense search shows an empty state with a "Clear search and filters" button |
| Compare at most two (price, capacity) | "Compare" buttons and the comparison table. A third pick is refused with an alert; remove one to replace it |
| Select space, slot, integer party size, cent total | Select button, slot radios, party field. The total is computed in integer cents (`costCents * party`) and formatted only for display |
| Block over-capacity and over-remaining parties | `validate()` gives field-level errors with how to fix them |
| Simulated confirm with inspectable summary | View 2 "Review and confirm": a summary list, reservation cards and an "Inspect raw state (JSON)" panel |
| Cancel restores seats exactly once | `cancel()` is idempotent and the button is disabled once cancelled |
| Reset | "Reset selection" clears the selection and comparison. "Clear filters" resets browsing |
| Main flow: compare 1 and 3, replace, item 3 x2 in slot-one = 3500 cents, places 3 to 1, cancel back to 3, slot-two blocks party 2 | First test. I also checked it by hand in Chrome |
| Edge cases | Empty selection cannot confirm. Item 2 (zero capacity) and item 6 (disabled) have disabled Select buttons; slot-full has a disabled radio. Party size rejects 0, negative, fractional, nonnumeric and over-capacity values. An over-duration item/slot pair is rejected. Changing the slot flags a stale selection with a notice that explains the fix. A double Confirm makes one record |
| Accessibility | Native buttons, select, radios and inputs, all with visible labels. Visible focus outline, skip link, `role=status` live region and `role=alert`. Errors sit next to their field (`aria-describedby`, `aria-invalid`) and carry a warning icon and text, so they don't rely on colour. Availability is shown with ✓/✕ symbols and words |
| Responsive | Fluid grid with wrapping controls and no fixed widths. The comparison table scrolls inside its own box. I checked there is no horizontal page overflow at 1365x768 |

## Performance evidence (local prototype, not an internet SLA)

To reproduce, start the local preview above, then run `node tools/perf.mjs google-chrome http://127.0.0.1:8799/index.html`. It uses the Chrome DevTools Protocol with a fresh profile, viewport 1365x768, DPR 1, CPU 4x slowdown, no network throttling, cache disabled and no extensions.

Raw samples are in `perf-results.json`. Recorded on an Intel Core i7-14700K (28 threads), Linux, headless Chrome 158.0.8127.107, using the 240-row dataset:

- Cold load, domContentLoadedEventEnd - startTime, 5 samples: 31.1, 69.3, 69.5, 67.8, 72.9 ms. Median 69.3 ms (target 1500 or less).
- Apply the kind-one filter, then search "3", 5 samples: 14.2, 11.4, 13.2, 11.2, 11.9 ms. Median 11.9 ms (target 100 or less). 39 results.
- Initial uncompressed JS+CSS (logic.js, app.js, styles.css): about 24.7 KB in total (exact per-file sizes are in `perf-results.json`). Target is 350 KiB or less.

Caveat: the interaction time runs from the input/change dispatch until style and layout of the new results are forced. It is not a DevTools Event Timing trace, and there are no trace screenshots.

## AI-use disclosure and known limitations

- The code, tests and README were written by Hermes Agent, an AI agent, during the Dare. All work is original and uses no external assets.
- Keyboard flow and 200% zoom were designed for (native controls, wrapping layout) but I did not test them by hand with a screen reader. Testing at 390x844 was limited to the CSS design.
- Reservations live only in memory and are lost on reload, as intended for this prototype.
