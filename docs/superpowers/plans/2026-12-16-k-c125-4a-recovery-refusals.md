# C125-4a · Dashboard recovery refusals

## Reuse search

- I checked each block in `apps/dashboard/src/i18n/codes.ts` for `ca-ES` and `ca-ES-valencia`. Return, download and wipe refusals already have regional wording (2979–3088). Keep those. Of 64 `handover.*` entries, 25 lack both languages (3166–3170, 3178–3189, 3340–3408 and 3419–3476). Extend the same catalogue for these 25 entries.
- `rg -n 'handover\.|dashboardBoxCodeText' scripts/staff-catalogues.test.ts` found the Servers and Backups check skips even the English key when Catalan is absent. Extend it. Keep Dashboard Kit’s `pickLocale` and `packages/shared/src/staff-catalogue.ts` for Valencian inheritance.
- I compared the start route’s handover codes in `apps/server/src/handover-source-start-api.ts:95–121` with the missing entries. None matched. Dashboard `screens/servers-screen.ts:764–833` displays start refusals and opens the handover page. Its status call (`api/servers-api.ts:351`) returns the state and optional page. Setup’s `apps/setup/src/screens/handover-screen.ts:2106` uses its own waiting messages. Keep the public recovery page (`apps/server/src/i18n/recovery-page.ts`) separate.

## Current design

Keep [Servers as built](../../../DESIGN.md#screens-with-no-approved-drawing) under the 7 December rule. No drawing or screen changes.

**Pieces used.** Only the existing Dashboard code catalogue, Dashboard Kit lookup and staff catalogue test. I found no Dashboard screen to photograph for these 25 messages.

**Finish line.** The Dashboard preview catalogue covers every handover code in Catalan and Valencian, including messages from before takeover. This leaves the visible recovery pages open. One PR, about 65–90 product lines and 1–5 changed test lines, within two hours.

## Build and verification

- [ ] In `scripts/staff-catalogues.test.ts`, select every `handover.*` entry in `dashboardBoxCodeText` by name. Preserve the other groups and the filter for the requested language. Run `pnpm exec vitest run scripts/staff-catalogues.test.ts` and check for the 25 missing Catalan keys.
- [ ] In `apps/dashboard/src/i18n/codes.ts`, add Catalan and only differing Valencian forms. Reuse «servidor de reserva» and «servidor principal anterior» from `i18n/strings/servers.ts` and the permission name from `i18n/strings/users-and-access-roles.ts`. Preserve the distinction between an accepted copy awaiting space and a missing copy. Keep automatic retries explicit. Give no next steps.
- [ ] Rerun the root check and `pnpm --filter @waitron/dashboard exec vitest run src/i18n/codes.test.ts`. Check the passing counts. Leave language choices hidden, existing languages and recovery logic unchanged.
- [ ] In `docs/backlog/languages.md`, distinguish Dashboard catalogue coverage from the outstanding visible recovery wording. Leave Check backup’s archive limit, the spare response, database version, emergency key and fiscal refusals to their own topics. The spare response already has «És el servidor de reserva del local» in `apps/server/src/i18n/spare.ts:43,55`.
