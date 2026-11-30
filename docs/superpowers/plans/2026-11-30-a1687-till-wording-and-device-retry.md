# A1687 Till wording and device retry implementation plan

A till that retries a returning device's join after losing the reply keeps the original device row. A manager's Cancel or number check targets the ask they saw, even if the next ask comes in the same millisecond. Work inline and test first. The watcher needs to decide whether this pairing improvement warrants changing the temporary cookie format. The [recorded behavior](../../developers/conventions-ui.md) leaves the original row disabled when a reply is lost.

## Till wording

- [ ] Retire the [Kitchen title and legacy unit entries](../../backlog/till.md#remaining-till-unit-and-tab-edges-open-unqueued-a379a385-run-it-review). A182-2 removed `tab-shell.ts` in #1800. Nine focused Chromium cases passed on the base, including the Spanish kitchen chooser and a kitchen display with no operator tab header. Live offers, their variants and the server's retained products all supply a unit. The two held-order checks in `working-order.test.ts` passed on the base. The weighing screen takes its product from the same picker. Leave the owner-gated `EACH_UNIT` move in its own backlog bundle.

## Return to the same device after a lost reply

- [ ] In `join-e2e.test.ts`, lose a returning ask's reply and retry with the original cookie. Assert the original id, one waiting ask and Pair onto the original row. Keep the existing early-deny and overtaken-knock checks. After a poll, ask again and then deny before polling. The next ask still uses the original id. Losing the successful poll reply also keeps the browser paired to the same identity when Pair completes.
- [ ] In `device-session.ts` parse the existing `id.candidate` format and the returning ask's `id.candidate.prior` in the same HttpOnly cookie. Status and active sign-in read the candidate only. In `device-api.ts` and `join-requests.ts`, only a returning join may use the prior token to match the current hash of a disabled device. Each new cookie's prior token is the proof that matched on that knock. Recheck the current hash and the observed pending token hash or absence inside the write transaction before replacing an ask.
- [ ] Rotate the stored hash only in the same transaction as a successful candidate poll for an existing device ask while the device is disabled and undeleted, or through the existing Pair write. The existing window, number check, claim and approval still apply. Keep the current inactive-route refusals and the immediate-approval dev path outside this waiting-ask change.

## Keep two asks distinct

- [ ] Freeze the clock in `join-e2e.test.ts`, deny successive asks, and open a third under the same device id. Assert three increasing `createdAt` values. The stale Cancel and number check answer `join_request.not_found` and the third ask still pairs.
- [ ] Keep one last device ask timestamp in `pairing-mode.ts` for the server process and remember the value actually written, including a bump when replacing a waiting ask. In the `device-api.ts` join transaction allocate a millisecond after that value when it is at or ahead of now and less than `JOIN_TTL_MS` ahead. Otherwise use wall time so a clock correction cannot immediately expire a new ask. Keep the existing dashboard fields and expiry checks. Exercise the backward step with the pairing clock pinned.

Update `docs/backlog.md`, `docs/backlog/till.md` and `docs/developers/conventions-ui.md`. Keep W104's real-box QR look in the Add a device bundle and delete only its finished W105b point and detail. Run `join-e2e.test.ts`, `join-requests.test.ts` and `pairing-mode.test.ts`. Estimate about 110 added production lines and 185 test lines plus docs. Keep one PR if it fits the queue's roughly 300-line target, with the stale wording cleanup eligible for a separate docs-only change if needed.
