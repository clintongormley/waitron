# C125-4a · Cloud account mail and Spanish venue defaults

## Reuse search

- `rg 'mailPreference|cloudEmailLocale|accountEmail|staffNotice' apps/server/src` found #6793’s split in `certificate-reminder-mail.ts`. Reuse `mailPreference` from `manager-email-recipients.ts:75` without its manager lookup. Keep `cloud-email.ts:340` unchanged for certificates, reports, attendance, alerts and invoices. `mail-sender.ts:498–525` separates Cloud requests from local mail.
- `rg 'defaultLocale|resolve(Installed)?CountryLocale|readVenueLocale' apps packages` traced `country/src/country.ts:363` through `country-packs/src/registry.ts:155` to Setup’s first owner (`setup-provision-input.ts`), starter staff wording (`starter-languages.ts`) and `venue-locale.ts` → `boot.ts` and `replacement-hold.ts`. Reuse Spain’s country default. Only its province preferences need editing.

## Current design

- [Stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), paired release chosen 30 November. The watcher cleared [eight staff defaults](2026-12-01-c125-4a-regional-staff.md#release-candidate) on 1 December and brought [that release check](2026-12-19-k-c125-4a-remaining.md#release-only-after-parity) forward on 22 December. Language selection only. No drawing, format or pattern changes under [DESIGN.md](../../../DESIGN.md#current-drawings).

## Pieces used

- Keep `session-locale.ts` and `login-locale.ts` precedence (saved choice, browser, venue), `shared/src/locales.ts` English and Spanish choices and `i18n/mail-words.ts` regional wording.

## One Waitron pull request

Run each group’s named suites with `pnpm --filter @waitron/<package> exec vitest run src/<file>.test.ts …` before and after its change. Check failure reasons, then passing counts.

- [ ] **Mail red.** In the four server mail suites below, seed `ca-ES`, exact `ca-ES-valencia` and `gl-ES` directly. At a Spanish venue expect `es-ES` and observe `en-GB`. Use Valencia’s `readVenueLocale` for a reset and check the captured Cloud request after `runMailPass`. Check `staffNotice.locale` for password and manager PIN changes, old-address and role notices. Retain checks on local text, recipients and facts.
- [ ] **Mail green.** For `accountEmail.locale` and `staffNotice.locale` only, feed `mailPreference(deps.venueLocale, locale).language` to `cloudEmailLocale`. Use `issued.locale` for account actions and `words.locale` for notices. Explicit EN/ES wins even at the opposite venue. Regional or absent preferences take Spanish at Spanish-language venues and English elsewhere. Correct `docs/backlog/languages.md:72` and retain provider verification.
- [ ] **Venue red.** In `registry.test.ts`, offer Catalan and Valencian alongside EN/ES only in the resolver test. Expect Spanish for 03, 07, 08, 12, 17, 25, 43 and 46 and observe Catalan. Check an explicit Valencian override wins. In `spain.test.ts` and `boot.node-configuration.test.ts` assert the areas exist without a staff override. Pin all eight in `venue-locale.test.ts`, restoring Barcelona after each case. The shipped list alone masks the error.
- [ ] **Venue green.** Remove only the `CATALAN` set and its `localeFor` branch in `spain.ts`. Keep Galicia with lane G, all other provinces, demos, content and receipt rules including Catalonia’s fixed Catalan receipts. Remove stale Barcelona comments. Rerun both groups plus server `manager-email-recipients`, `certificate-reminder-mail`, `login-locale` and shared `locales`.

Estimate 5 product files (+8–18, −6–12), 8 test files (+55–100, −15–35), 2 docs including this plan (+45–55, −1), none generated.

```
Land-check:
product: 8-18
tests: 55-100
files:
- apps/server/src/account-mail.ts
- apps/server/src/account-mail.test.ts
- apps/server/src/security-change-mail.ts
- apps/server/src/security-change-mail.test.ts
- apps/server/src/email-changed-mail.ts
- apps/server/src/email-changed-mail.test.ts
- apps/server/src/role-membership-mail.ts
- apps/server/src/role-membership-mail.test.ts
- apps/server/src/boot.node-configuration.test.ts
- apps/server/src/venue-locale.test.ts
- packages/country-es/src/spain.ts
- packages/country-es/src/spain.test.ts
- packages/country-packs/src/registry.test.ts
- docs/backlog/languages.md
- docs/superpowers/plans/2026-12-22-k-c125-cloud-defaults.md
```
