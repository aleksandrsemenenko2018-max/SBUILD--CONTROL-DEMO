# UI language and form accessibility inventory

Baseline: `0e310632514d352ff2a0419161d1d7b4defff3e7`. Static translation markers were counted in `app.html`; the counts indicate a surface to inspect, not estimated language coverage. Modules can render controls after page load. The isolated tests already covering login/navigation, core report editing, the estimate table, and the photo upload form were not rerun manually.

| Main surface | Coverage / next action |
| --- | --- |
| Tasks, issues and attendance entry | Before this change the issue form had no static translation markers. Its title and description relied on placeholders. Assignment and state had unnamed selects, raw English codes appeared in Ukrainian, and feedback stayed Ukrainian. This package covers that issue workflow and checks name/choice/feedback continuity at 360 CSS px. The separate attendance table and task assignment editor remain distinct. |
| Materials, procurement and warehouse | Request and movement inputs now have visible names; choices, generated blanks and the request/movement feedback are localized. The 360 px component test preserves typed values and the underlying request/transfer payloads. Routing and document/expense subpanels remain separate; stock and approval rules did not change. |
| Project routing, zones and service visits | Floor/room/segment headings, choices, dynamic codes, validation, row actions and feedback now switch between all three languages without translating project or zone names. One 360 px component test preserves the chosen parent, name and submitted hierarchy values. The main service-visit schedule now has three-language labels, dynamic states and feedback. The focused mobile component test retains the date, worker, title and exact scheduling RPC. Rates, urgent requests and night intervals are separate subpanels and were not changed. |
| Weekly finance/analytics | The main weekly earnings table now has localized column labels, statuses and messages, aligned amounts and a keyboard-scrollable labeled region. A 360 px Chromium test checks that language switches preserve amounts, names, the selected week and the read-only query. The separate attendance panel also has localized editor labels, messages, summary and daily table captions/states, while preserving recorded days and free-text notes. The read-only ledger chart has localized filters, period and metric labels, notes and keyboard access to the monthly data table; switching language does not query the ledger again or alter cents. The ledger-entry form now translates transaction types, amount/currency/quote labels and its controls without resetting the entered amount or a selected read-only quote. Submission and reversal logic were not exercised or changed by that package. Currency settings and quote history now localize the visible controls and status; the rate history table is labeled and keyboard-scrollable. One 360 px test preserves the selected catalog currency, date, full eight-decimal rate, source and existing edit access, without a write. The separate payroll approval panel translates role/decision controls, row statuses and feedback, with a visible note label; one 360 px browser test preserves the amount, typed note and the delegated role’s available actions without a write. Ledger history, totals and reversal feedback now have three-language labels; the reversal boundary test keeps the same amounts, filters out unavailable actions, and confirms that cancel and overlong reasons never write. Cash projection now localizes the draft form, accessible movement controls, signed balance labels and saved/comparison feedback. Its focused browser check uses the existing local calculations without a backend call or posted transaction. The payout correction journal, foreign-currency payment confirmation and adjustment subpanels remain separate. Rates, posting and access logic were not changed. |
| Material reference and calculator | Directions, product labels and messages are separate from app controls. Translate controls without inventing translations of manufacturer specifications. |
| Reports and photos | Core report authoring and photo attachment controls have identified coverage. Other archive, rules and recheck responses still require a separate delta; do not rerun the already-green estimate or photo tests just to examine those unrelated panels. |

These are locally exercised UI changes, not physical-device or private-HTTPS acceptance. Requirements №11 and №16 remain open for the untested surfaces.

### Corrections, adjustment drafts and FX confirmation

The payroll correction journal and adjustment draft/rule panels now translate
their headings, labels, statuses and controls. Currency-payment confirmation
translates without changing the recorded conversion, original input, or the
decision to cancel. The combined mobile-sized browser scenario uses only
synthetic read responses and asserts that it performs no writes. This does
not change approval rules or close the remaining live/physical acceptance for
№11 or №16.

### Labour cost and worker output

Estimate plan/actual and worker output labels translate in place, including
missing inputs/rates and loading states. The estimate table has a labelled,
keyboard-scrollable region; it retains the reported numbers and scope without
refetching when the language changes.
Crew-weekly approval analytics and transport plan/actual also translate
without changing the recorded totals or resetting the owner's unsaved notes.
All four views share one targeted browser check with read-only synthetic inputs.

### Project guidance controls

Search, edit, revision and source labels localize without changing stored
guidance, the search matching or owner-only editing. One read-only browser
scenario verifies source links, typed content and the read-only role.

### Stock movement and price histories

The separate read-only histories localize filters, summaries, visible states,
recorded purchase/customer price labels and retry actions. One mobile-sized
browser scenario verifies the exact search scope and prices, keeps typed
filters intact, and confirms inactive price access does not request/read rows.

### Client charges and saved weekly reports

The manual charge form and its revoke confirmation, plus weekly archive
validation/loading/result messages, now translate. Tests reuse the actual
handlers with synthetic reads, cancel revocation and start no writes. Charge
amounts, archive contents and the underlying access checks are unchanged.

### Work assignment editor

Labels, status history, predecessor controls and progress actions translate in
place. A focused mobile browser test keeps the draft, dates and project choices
intact and confirms that the existing predecessor wait and worker's role still
block unavailable actions. Project instructions and catalog guidance are not
rewritten and no assignment is made.

### Defects and reinspection

Localized inspection controls, status history and the guidance source label.
The existing technical text, review restrictions and source URLs stay intact.
One focused browser scenario uses read-only fixtures and preserves evidence
scope and notes through language changes.

### Checklists and deviations

The checklist selector, ordered-step controls and linked deviation panel
localize without rewriting the technical steps. One focused component scenario
preserves selected trades, partial checks and review notes; it confirms
unfinished ordered inspections still cannot be submitted and sends no writes.

### Owner's site cost budget

Translated budget controls and status sums in place. One synthetic read-only
browser scenario confirms preserved draft input and an exact budget/actual
difference, without widening access or changing calculations.
