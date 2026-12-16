# UI language and form accessibility inventory

Baseline: `0e310632514d352ff2a0419161d1d7b4defff3e7`. Static translation markers were counted in `app.html`; the counts indicate a surface to inspect, not estimated language coverage. Modules can render controls after page load. The isolated tests already covering login/navigation, core report editing, the estimate table, and the photo upload form were not rerun manually.

| Main surface | Coverage / next action |
| --- | --- |
| Tasks, issues and attendance entry | Before this change the issue form had no static translation markers. Its title and description relied on placeholders. Assignment and state had unnamed selects, raw English codes appeared in Ukrainian, and feedback stayed Ukrainian. This package covers that issue workflow and checks name/choice/feedback continuity at 360 CSS px. The separate attendance table and task assignment editor remain distinct. |
| Materials, procurement and warehouse | Request and movement inputs now have visible names; choices, generated blanks and the request/movement feedback are localized. The 360 px component test preserves typed values and the underlying request/transfer payloads. Routing and document/expense subpanels remain separate; stock and approval rules did not change. |
| Project routing, zones and service visits | Floor/room/segment headings, choices, dynamic codes, validation, row actions and feedback now switch between all three languages without translating project or zone names. One 360 px component test preserves the chosen parent, name and submitted hierarchy values. The main service-visit schedule now has three-language labels, dynamic states and feedback. The focused mobile component test retains the date, worker, title and exact scheduling RPC. Rates, urgent requests and night intervals are separate subpanels and were not changed. |
| Weekly finance/analytics | Weekly and ledger panels retain untranslated controls, statuses and report names. Treat this as presentation only; do not change rates, recognition, posting, or access rules. |
| Material reference and calculator | Directions, product labels and messages are separate from app controls. Translate controls without inventing translations of manufacturer specifications. |
| Reports and photos | Core report authoring and photo attachment controls have identified coverage. Other archive, rules and recheck responses still require a separate delta; do not rerun the already-green estimate or photo tests just to examine those unrelated panels. |

These are locally exercised UI changes, not physical-device or private-HTTPS acceptance. Requirements №11 and №16 remain open for the untested surfaces.
