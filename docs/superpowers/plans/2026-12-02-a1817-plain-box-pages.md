# A1817-1 · One card for the box’s plain pages

Staff, installers and guests see the Setup-style card and Waitron logo on every page in
[Round 13’s plain-page scope](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817).
Keep the wording, language choices, URLs, response status, caching, scripts, form actions and serving
conditions. Pages must work before certificate trust, during failed startup, and offline. Leave the
built apps and the other Round 13 features to their own work.

Land these PRs in order. Each delivers a usable set of pages and budgets three hours to an open PR.
Run new focused assertions before and after each change and retain existing behavioral assertions.
Capture real page output at 1280 and 390 px, light and dark, in each language the page serves.
Compare each with `pB-recovery` in Lane K’s receipts. Send captures through Lane P and the watcher
before landing on exact-head green CI.

1. **The shared card and its existing pages.** Make `apps/server/src/guide-pages.ts` and
   `html-page-tokens.ts` draw the 720 px card, logo, and 480 px layout with the spec’s tokens. Make
   `renderLogoBoxPage` delegate without adding a logo and retain its locale mapping. Keep guide
   anchors, form CSS and saved theme. Declare `color-scheme` in the head and at the root. Measure
   both widths and one logo in `guide-pages.test.ts`; run `waiting-page`, `waiting-start`,
   `restricted-page`, `removed-spare-page`, `spare-read-gate`, `handover-gate`, `declaration-pages`
   and the root `guide-page-tokens` test. Capture the guide and declaration, waiting variants,
   restricted and removed-spare choices, spare and stepdown. Document the shell in `conventions-ui.md`
   and `shared-pieces.md`. Estimate +85/−40 product lines and +45/−10 test lines.
2. **Recovery and restore.** Move `recovery-surface.ts`, `recovery-start-again.ts`,
   `recovery-restore.ts`, `recovery-bookings.ts` and `start-clock-waiting.ts` onto `renderBoxPage`.
   Supply the old heading, title and full locale, keep the saved theme script, and delete
   `renderDocument` from `html-page.ts`. Wrap existing forms in `.box-form` to keep action markup
   and the bookings insertion point. Mark the restore key invalid and describe its error together.
   Split Level, Free space, Last error, Missing triggers and Changed triggers in
   `i18n/recovery-page.ts` at their supplied labels. Preserve each complete sentence, including the
   free-space wording used by the connection page. Check exact joined text in both languages and
   horizontal scrolling inside long logs. Run the existing recovery surface, Start again, restore,
   Bookings Off, administrator, environment boot, personal-data and start-clock-waiting suites. Capture recovery status and
   actions, their answer pages and the restore clock. State in the PR that the change affects the
   recovery and restore pages’ look only. Estimate +100/−80 product and +55/−20 test lines.
3. **Other server pages.** Move `trust-page.ts`, `connection-bootstrap-page.ts`, `spare-read-gate.ts`’s
   main-back page, `cloud-sign-in-callback.ts`, the `setup-api.ts` placeholder and the
   `customer-menu-public.ts` index. Add the header slot for the connection page’s existing links.
   Keep device scripts and data attributes, spare refresh, guest links and Cloud return behavior.
   Main-back remains script-free. The callback admits only the existing script hash and hashes for
   the two inline styles, including the logo. Run the trust, connection, `boot`, `node-entry`,
   `discovery-api`, `spare-read-gate`, `cloud-api`, `setup-api` and `customer-menu-public` tests.
   Capture the six migrated page families. Estimate +90/−145 product and +45/−5 test lines.
4. **Offline till and print-agent setup.** Copy the card and decorative logo in `apps/till/src/offline-worker.ts`
   and the build styles currently in `apps/till/vite.config.ts`; test the styles through a small
   importable build module. Use plain logo markup so retry still finds the trust link first.
   In `apps/print-agent/src/setup-page.ts`, lay the existing sections inside one card. Run
   `offline-navigation`, `setup-page` and `setup-page.network`. Compare both embedded styles,
   tokens and logos in `scripts/guide-page-tokens.test.ts`. Add the A1795 guard for production
   whole-document string literals in these three apps, except the shell and two copies. Match
   `<!doctype html` case-insensitively and state that the guard misses dynamically assembled
   documents. Prove it once with a forbidden literal in a disposable
   copy. Capture the offline and print-agent states and remove the finished plain-pages part of A1817
   from `docs/backlog.md`. Estimate +115/−55 product and +90/−5 test lines.
