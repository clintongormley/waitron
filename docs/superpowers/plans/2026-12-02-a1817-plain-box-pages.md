# A1817-1 · One card for the box’s plain pages

Staff, installers and guests see the Setup-style card and Waitron logo on every page in Round 13’s
[plain-page scope](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817).
Keep the existing wording, language choices, URLs, response status, caching, scripts, form actions
and service boundaries. The pages must work inline, including before certificate trust, during
failed startup, and offline. Leave the other Round 13 features and the built apps out of this work.

Use three independently usable PRs of up to three hours each. For each, run the focused assertions
before and after the change and retain the existing behavior checks. Capture actual page output at
1280 and 390 px, light and dark, in both languages offered by each page. Compare each changed page
with the `pB-recovery` references. Keep captures in Lane K’s receipts and send them through Lane P
and the watcher before landing on exact-head green CI.

1. **Existing shell and recovery pages.** Update `apps/server/src/guide-pages.ts` and
   `html-page-tokens.ts`. Let `renderBoxPage` own the logo header, optional existing language links,
   and a 720 px card using the spec’s tokens and the 480 px breakpoint. Keep guide anchors and
   `BOX_FORM_STYLE`. Accept the existing document language and title when migrating callers, and
   retain system theming on script-free pages. Declare `color-scheme` in the head and at the root.
   Move `recovery-surface.ts`, `recovery-start-again.ts`, `recovery-restore.ts`, `recovery-bookings.ts`
   and `start-clock-waiting.ts` onto the shell. Remove `renderDocument` from `html-page.ts`.
   In `i18n/recovery-page.ts`, reuse the existing words as labels and values for the desktop grid and
   stacked phone layout. Preserve the recovery retry insertion point, redaction, escaping and
   HTTPS-only password forms. Keep long logs inside their own scrollable box. In `guide-pages.test.ts`,
   measure card and header layout at both widths and keep saved-theme checks. Run the existing
   `recovery-surface`, `recovery-start-again`, `recovery-restore`, `recovery-bookings`, `waiting-start`,
   `start-clock-waiting-page` and `declaration-pages` suites. Estimate about +170/−115 product lines
   and +65/−12 test lines.
2. **The rest of the server pages.** Move `trust-page.ts`, `connection-bootstrap-page.ts`,
   `spare-read-gate.ts`’s main-back page, `cloud-sign-in-callback.ts`, the `setup-api.ts` placeholder
   and the `customer-menu-public.ts` index. Keep the trust and connection language links in the card
   header, device scripts and data attributes, spare refresh, guest links and Cloud return behavior.
   Keep each route’s own content policy, with a hash for the new inline stylesheet on the Cloud
   callback so its existing script, connection and framing rules are preserved. Run `trust-page`,
   `trust-page.browser`, `connection-bootstrap-page`, `connection-bootstrap.entry`, `boot`,
   `spare-read-gate`, `cloud-api`, `setup-api`, `customer-menu-public` and `node-entry` cases.
   Estimate about +90/−145 product lines and +45/−5 test lines.
3. **Offline till and print-agent setup.** Copy the common card and logo into the built output from
   `apps/till/src/offline-worker.ts` and `apps/till/vite.config.ts` and into `apps/print-agent/src/setup-page.ts`.
   Keep the till retry and trust links and the print agent’s setup and pairing behavior. Run
   `offline-navigation.test.ts`, `setup-page.test.ts` and `setup-page.network.test.ts`. Extend
   `scripts/guide-page-tokens.test.ts` to compare the card styles and verify the tokens actually
   embedded in both copies. Add the A1795 guard for whole-document string literals in production
   source under these three apps, with the shell and these two copies as the only exceptions. Prove
   it once with a forbidden literal in a disposable copy. Update `docs/developers/conventions-ui.md`
   and the plain-pages part of A1817 in `docs/backlog.md`. Estimate about +110/−50 product lines and
   +85/−5 test lines.
