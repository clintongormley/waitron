# A1687 Till wording and device retry implementation plan

A till that retries a returning device's join after losing the reply keeps the original device row. A manager's Cancel or number check targets the ask they saw, even if the next ask comes in the same millisecond. Use the existing join window, number check, claims and approval. Work inline and test first.

## Till wording

- [ ] Retire the [Kitchen title entry](../../backlog/till.md#remaining-till-unit-and-tab-edges-open-unqueued-a379a385-run-it-review). A182-2 removed `tab-shell.ts` in #1800. Nine Chromium cases in `till-app.pass-screen.test.ts` and `till-shell.test.ts` passed on the base. They show the Spanish kitchen chooser and a kitchen display with its own board and no operator tab header.
- [ ] Trace the no-unit fallback through live offers and retained order reads. `menuOfferToTillProduct` always assigns the offer's unit. If a supported retained payload can omit it, assert the Catalan, Galician and Basque `u` in `product-name.test.ts`, observe the failures, and have `product-name.ts` reuse the existing `EACH_UNIT` from `units.ts` through browser-safe `unit-presentation.ts`. Keep the kilogram abbreviation `kg` and the English and Spanish cases. Retire the legacy wording entry as stale if every supported payload has a unit.

## Return to the same device after a lost reply

- [ ] In `join-e2e.test.ts`, lose a returning ask's response, retry with the original cookie, and check the same id, one waiting ask and Pair onto the same row. Preserve the existing deny-before-first-poll and overtaken-knock cases. Cover an early deny and a lost status reply with the same cookie the browser would have at each point.
- [ ] In `device-api.ts`, `device-session.ts` and `join-requests.ts`, defer rotation of the disabled device's stored hash until a matching status poll or Pair. The returning ask's HttpOnly cookie carries the candidate token and the prior token. Only the returning-join route can consult the prior token, and it must match the *one current hash* on a disabled row. This lets a browser still use its existing proof if the ask ends before it polls. The candidate proves a pending ask or, once promoted, the device. In the existing transaction recheck the current hash and the pending ask identity before replacing an ask. Ordinary device sign-in only reads the candidate. After the browser confirms receipt, the prior token ceases to prove anything. The existing approval and delete checks remain in force. The immediate-approval dev path is outside the W105b waiting-ask case.

## Keep two asks distinct

- [ ] In `join-e2e.test.ts`, freeze the wall clock, deny two successive asks and open a third under the same device id. Assert three increasing `createdAt` values, a stale Cancel and number check returning `join_request.not_found`, and that the third ask still pairs.
- [ ] Use the existing in-memory `pairing-mode.ts` instance to remember the last device ask time through the request's removal. Allocate a later millisecond for a same-clock retry within that server process. Use it in the existing `device-api.ts` join transaction when calling `createJoinRequest`, keeping `createdAt` in the dashboard contract and the existing expiry rules. Keep the window's existing behavior across restart and check that a backward clock correction still permits a fresh ask.

Update `docs/backlog.md`, `docs/backlog/till.md` and `docs/developers/conventions-ui.md`. Keep W104's real-box QR look with a direct link under the remaining till device work. Run `join-e2e.test.ts`, `join-requests.test.ts`, `pairing-mode.test.ts` and the till cases named above. Aim for about 100 added production lines and 150 test lines, plus documentation. Keep one PR if it fits the queue's roughly 300-line target. If splitting is needed, land the wording separately and keep each PR usable on its own.
