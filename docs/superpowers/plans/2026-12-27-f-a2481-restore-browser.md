# A2481 · Restart the installed browser after restore · `fix/f-a2481-restore-browser`

## Reuse search

- Searched `deploy/box` and `scripts` for `ca.crt`, `certutil` and `labwc --exit`. Extend `waitron-screen.sh:14–29,38–55`. Reuse its local certificate fetch, HTTPS check and startup trust replacement. Keep `waitron-screen.service`’s three-second restart. The idle check needs input and trusts the old certificate, so it cannot trigger this recovery.
- [Box screen PR 1](2026-12-27-f-a2481-box-screen.md) assigns packaging to K. Handle it here once. Keep [B3 §9](../specs/2026-10-21-b3-usb-installer-design.md#9-the-boxs-screen-the-owners-18-q2-and-q3) and the [fresh profile](2026-12-27-f-a2481-fresh-start.md). Extend the launcher tests. Skip `bench/box-installer/run.mjs:206–211` for proof because it ignores HTTPS errors.

## One PR after #7498 (`fb8e86ebf9`)

**Fault** · The installed launcher checks the box’s certificate authority only at startup. After restore, the open browser can keep failing to reach the box (lane E, A2490 run 2, finding 3).

Watcher, lane F `questions.md`, 27 December 11:38–11:39, point 1 only. Leave ordinary browsers, installer (`SCREEN_URL`), server, idle rules, policy and all pages unchanged. The master key page waits for A2516. No visual change.

1. **Reproduce first.** In an isolated headless Debian 13 guest, use a disposable memory overlay, guest loopback only and scratch under `mktemp -d`. No physical disk, host networking, installer or host changes. Use the base launcher with controlled replies for the red test below. Reserve the guest for step 4.
2. **Red first.** In `scripts/waitron-screen-sh.test.mjs`, keep Chromium’s stand-in alive through controlled polls with a deadline. Run `pnpm exec vitest run scripts/waitron-screen-sh.test.mjs --maxWorkers=2` alone. Watch “verified replacement ends the untouched session” fail because no `labwc --exit` arrives while Chromium runs. Control ten-second sleeps separately, off by default. Keep startup order checks separate from polling. Let the stand-in exit signal release Chromium. Check unchanged, failed, malformed and mismatched replies leave A running, then verified B (including restore HTTP 503) ends the session once.
3. **Fix and rerun.** While installed Chromium runs, poll `http://127.0.0.1/ca.crt` every ten seconds with the existing timeout and proxy bypass. Compare a separate file in the temporary profile with `$HOME/box-ca.pem`. Retry failures without changing live trust. Call `labwc --exit` only if the authority changed and the new one passes the same local HTTPS check as startup. Tie the loop to the launching shell. Check it ends after a killed launcher as well as a browser exit. Share the HTTPS check and keep startup failure codes. Let startup fetch, verify and rebuild Chromium’s trust store. Rerun the suite including installer, crash and idle cases. Document any verified authority change in the box backlog. Add a dated pointer to the earlier plan at line 18 leaving K the installed key-binding check.
4. **Prove trust.** In the guest above, serve a polling page under authority A. Swap both the local authority and HTTPS certificate to B at the same address, closing old connections. With normal kiosk Chromium verification and no input, record A’s page loading, the old browser exiting, one new browser and an uncached 200 with B’s marker.

Land-check:
product: 20-40
tests: 40-80
files:
- deploy/box/waitron-screen.sh
- scripts/waitron-screen-sh.test.mjs
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-27-f-a2481-box-screen.md
- docs/superpowers/plans/2026-12-27-f-a2481-restore-browser.md
