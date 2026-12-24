# №338: draft and approve a missing work position

For an approved current spreadsheet/PDF version that is missing a matching operational work item, the owner may create a draft from the exact selected work row with an explicit zone. No amount, rate, catalogue or room mapping is inferred. Material rows are excluded. The server checks project/zone access and repeats only the same draft for an identical source row and version.

The owner may then independently choose an already approved work catalogue item with the same unit, enter a reason, and confirm a plan-only approval. The action exposes no stored catalogue price and copies no worker/client rates. It approves the quantity in the operational estimate, not a worker payout, a customer charge, or any existing report. The user then reopens the normal reviewed mapping to pin the exact approved item to the source. Versions previously mapped cannot acquire additional operational positions by this route.

Existing private staging RPCs for saving/opening imported versions are unchanged. Verify the latest source, no duplicated plan on retry, the role restrictions and the final catalogue mapping on the pinned private build. No production or real payment verification is implied.
