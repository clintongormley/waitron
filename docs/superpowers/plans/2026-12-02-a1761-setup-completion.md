# A1761-2 PR D · Setup completion after restart

After setup or a restore, leave the page open. It will tell you when the box is back and then offer Dashboard and Point of Sale. On a restored box, you can follow the link to reconnect a device that used the old IP address. This is the owner’s 2 December follow-up to #4933, relayed at 13:00 in Lane K’s questions.md. The POS device and migration work remains under the [data and server plan](2026-12-01-a1761-pos-device-data-and-server.md).

## Restart and recovery

- In `apps/setup/src/screens/done-screen.test.ts`, first reproduce that app links can be followed while the box is restarting. Use the real `SetupApi` with responses for a setup status, a missing route on the new boot, an unreachable box, a 200 health response reporting `tradingAvailable: false`, and then the healthy response. Assert the visible readiness message and real link targets only after the healthy response. Keep the existing clock-confirmation, failed-start and joining-spare cases. Add one case that reaches the slow message and then recovers.
- In `apps/setup/src/api/client.ts`, add an uncached same-origin GET of `/health`, with a signal. A usable response is successful JSON with `ok: true` and no `tradingAvailable: false`. Reuse the status and recovery reads with an optional signal so a slow request cannot freeze the poll. In `done-screen.ts`, add that health check where the existing loop would declare the box ready. Keep the existing waiting-clock and recovery branches, the restore key they depend on, and the spare-join path. Hide the app links until ready. Keep the recovery link on a failed start. Reuse the 5-second request timeout and the existing slow polling timing after 60 seconds. In the slow state, tell the person to check the box is on and this device is connected to its network. Keep checking while the page is open. Retain the single visible status announcement for changes that affect the person’s next step.

## Words and links

- In `done-screen.test.ts`, pin the new backup heading, Point of Sale link label, reconnect heading and actual `/setup/trust` anchor on the restore page. In `done-screen.ts` and `apps/setup/src/i18n/strings/finish.ts`, update those words in English and Spanish and update the staged Catalan and Valencian counterparts with the existing catalogue. Keep the reconnect instructions translatable around the link. Update both `apps/server/src/guide/{en,es}/backup-recovery.md` pages and the relevant backlog text.
- Run the changed screen and client test files and relevant catalogue and guide checks. Show the real Setup frame at phone and desktop widths in both themes for Lane P, then obtain the owner’s wording decision through the watcher. Keep the change to Setup completion and its guide. Reuse the existing server URLs. Leave wider wording changes to A1796 and regional downloads to C125-4a.

Estimated addition to #4933 is 80–120 product lines including wording and 70–110 test lines.
