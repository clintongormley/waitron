# A1687 Till wording and device retry implementation plan

A till that retries a returning device's join after losing the reply keeps the device's original row. A manager's Cancel or number check targets the ask they saw, even if the next ask comes in the same millisecond. A legacy product without a unit uses the enabled content language's unit wording.

The ask and its limits are in the [till wording detail](../../backlog/till.md#remaining-till-unit-and-tab-edges-open-unqueued-a379a385-run-it-review) and [W105b detail](../../backlog/till.md#what-w105b-left-open-1248-a-disabled-device-coming-back-as-itself). Work inline, test first, and use the existing join window, claim, number check and approval. The box QR look in W104 is a separate backlog point.

## Till wording

- [ ] Check the supported kitchen navigation. A182-2 deleted `tab-shell.ts` in #1800. Run `src/till-app.pass-screen.test.ts` for `offers the narrow floor kitchen rows` and `src/widgets/till-shell.test.ts` for `keeps the language chooser on a kitchen display`. The former checks the Spanish Kitchen screens label. Retire the stale title entry if the current paths already use the Spanish strings or the venue's board name.
- [ ] In `apps/till/src/widgets/product-name.test.ts`, assert the fallback each abbreviation and the kilogram label for Catalan, Valencian and Galician, with those languages enabled individually. Use the existing `unitPresentation` resolver. Put translations for the legacy each label with the menu's existing starter unit translations in `packages/menu/src/starter-content.ts` and reuse the kilogram wording and `kg`. Keep the precision and the counted-versus-weighed behaviour pinned by `product-name.test.ts`. Run that file and the existing English and Spanish cases.

## Return to the same device after a lost reply

- [ ] In `apps/server/src/join-e2e.test.ts`, submit a real returning ask, discard the response and retry with the browser's original cookie. Check the same device id and exactly one waiting ask, then Pair and read the same enabled device. Check that the old cookie cannot sign in after Pair and stops proving a returning join once the new cookie has polled.
- [ ] Keep the previous hash on `devices` only for join recovery while the row is disabled. In `join-requests.ts`, accept it only as proof to retry a returning ask. Keep the hash of the proof the browser used across a retry and continue rotating the current token. A status read with the current proof, approval or deletion clears the recovery proof. Re-read proof under the existing write transaction. The new token still travels in the existing HttpOnly cookie. The previous token never works on active-device routes. This revisits the duration of join-only proof discussed in #3772 and needs the watcher's clearance. Dev mode's immediate approved join is outside the W105b waiting-ask case.

## Keep two asks distinct

- [ ] In `join-e2e.test.ts`, freeze the clock, cancel an ask, make another under the same device id, then submit the old Cancel and number check. Both answer `join_request.not_found` and the current ask still pairs.
- [ ] Give device asks a stored `requestVersion` from `newId()` in `packages/db/src/schema/join-requests.ts`. `createdAt` stays the wall time for expiry and sorting, so a clock correction does not push new asks into the future. Use the version in `join-requests.ts`, `join-api.ts`, `apps/dashboard/src/api/devices-api.ts` and `screens/devices-screen.ts` to identify the ask in the list, refresh, Cancel and number check. Keep print-agent approval on its existing path. Exercise the route and dashboard files that assert those actions and their request bodies.

Update `docs/backlog.md`, `docs/backlog/till.md` and the returning-device description in `docs/developers/conventions-ui.md`. Rebuild core's starting migration and run the five schema guards in CLAUDE.md. Disclose the venue reset in the pairing PR. Aim for about 110 added production lines and 160 test lines across both parts, plus the generated baseline and documentation. Split the wording and pairing PRs if the combined patch exceeds the queue's roughly 300-line target. Each must stand on its own.
