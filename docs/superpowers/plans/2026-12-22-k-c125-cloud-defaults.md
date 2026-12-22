# C125-4a · Cloud account mail and Spanish venue defaults

## Reuse search

- `rg 'mailPreference|cloudEmailLocale|accountEmail|staffNotice' apps/server/src` found #6793’s split in `certificate-reminder-mail.ts`. Reuse `mailPreference` from `manager-email-recipients.ts:75` without its manager lookup. Leave other callers outside this staff change, including invoice mail (`invoice-email.ts:105`). `mail-sender.ts:498–525` separates Cloud requests from local mail.
- `rg 'defaultLocale|resolve(Installed)?CountryLocale|readVenueLocale' apps packages` traced `country/src/country.ts:363` through `country-packs/src/registry.ts:155` to Setup’s first owner (`setup-provision-input.ts`), starter staff wording (`starter-languages.ts`) and `venue-locale.ts` → `boot.ts` and `replacement-hold.ts`. Reuse Spain’s country default. Only its province preferences need editing.

## Current design

- [Stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), paired release chosen 30 November. The watcher cleared [eight staff defaults](2026-12-01-c125-4a-regional-staff.md#release-candidate) on 1 December and brought [that release check](2026-12-19-k-c125-4a-remaining.md#release-only-after-parity) forward on 22 December. Language selection only. No drawing, format or pattern changes under [DESIGN.md](../../../DESIGN.md#current-drawings).

Watcher, 1 December 08:50, Lane K archive questions-to-2026-12-01.md line 168, “venues in 03, 07, 08, 12, 17, 25, 43 and 46 keep Spanish (es-ES) as their venue default after Catalan ships.”

## Pieces used

- Keep `session-locale.ts` and `login-locale.ts` precedence (saved choice, browser, venue), `shared/src/locales.ts` English and Spanish choices and `i18n/mail-words.ts` regional wording.

## One Waitron pull request

Run each group’s named suites with `pnpm --filter @waitron/<package> exec vitest run src/<file>.test.ts …` before and after its change. Check failure reasons, then passing counts.

- [ ] **Mail red.** In the four server mail suites below, seed `ca-ES`, exact `ca-ES-valencia` and `gl-ES` directly. At a Spanish venue expect `es-ES` and observe `en-GB`. Use Valencia’s `readVenueLocale` for a reset and check the captured Cloud request after `runMailPass`. Check `staffNotice.locale` for password and manager PIN changes, old-address and role notices. Retain checks on local text, recipients and facts.
- [ ] **Mail green.** For `accountEmail.locale` and `staffNotice.locale` only, feed `mailPreference(deps.venueLocale, locale).language` to `cloudEmailLocale`. Use `issued.locale` for account actions and `words.locale` for notices. Explicit EN/ES wins even at the opposite venue. Regional or absent preferences take Spanish at Spanish-language venues and English elsewhere. Update `docs/backlog/languages.md:72–76` with provider verification, the English fallback if Galicia adopts gl-ES at release and the need for Cloud to distinguish duplicate role names before regional templates ship.
- [ ] After #6803, check the exact role-change body using the catalogue and verify deletion names the custom role as shown at removal (`roles.ts:417` queues its name before deletion). Keep the qualifier for built-ins only. Watcher, 22 December 10:47.
- [ ] **Venue red.** In `registry.test.ts`, offer Catalan and Valencian alongside EN/ES only in the resolver test. Expect Spanish for 03, 07, 08, 12, 17, 25, 43 and 46 and observe Catalan. Check an explicit Valencian override wins. In `spain.test.ts` and `boot.node-configuration.test.ts` assert the areas exist without a staff override. Keep one Barcelona case in `venue-locale.test.ts`, removing stale comments at 24 and 46. Run `setup-api.test.ts` for the first owner without browser preferences. The staged resolver test covers the province choice that the shipped list masks.
- [ ] **Venue green.** Remove only the `CATALAN` set and its `localeFor` branch in `spain.ts`. Leave Galicia for the release decision in `docs/backlog/languages.md`, all other provinces, demos, content and receipt rules including Catalonia’s fixed Catalan receipts. Rerun both groups plus server `manager-email-recipients`, `certificate-reminder-mail`, `login-locale` and shared `locales`.

Estimate 5 product files (+8–18, −6–12), 8 test files (+55–120, −15–35), 2 docs including this plan (+45–55, −1), none generated.

```
Land-check:
product: 8-18
tests: 55-120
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
