# A1851 Part 6 — print agents say Pair

In **Add an agent** on the Printers page, press **Pair** beside the agent. **Pair this print agent** asks you to tap the number shown on the agent’s setup page. The setup page and Printers guide use the same words. This is one copy-only PR for Part 6. Estimate 25–35 product-code lines and 20–35 test lines, plus two guide edits and one backlog sentence.

## Current design in `DESIGN.md`

- **Printers** `2026-12-01-printers/p5.png`, Printers page spec §“Print agents (`p5`)”, approved 1 December 2026. A1851 [decision 11 and Part 6][spec] give the owner’s 4 December 2026 wording decision (“pair too”).
- **Plain pages** `2026-12-02-built-twice/pB-recovery-1280.png` and `pB-recovery-390.png`, one-of-each UI spec Round 13, approved 2 December 2026.

## Pieces used

- `apps/dashboard/src/screens/printers-screen.ts` keeps its Add modal, request rows, number dialog and footer using `wt-modal.ts`, `wt-card.ts`, `wt-dialog.ts`, `wt-button.ts` and `wt-form-actions.ts` in `packages/ui/src/components/`. Its existing `printerTime` and `relativeTime` keep the two time displays.
- `apps/print-agent/src/setup-page.ts` uses its own `layout` and `connectionCard`. The guide uses `renderGuide` in `apps/server/src/guide-markdown.ts` and `renderBoxPage` in `apps/server/src/guide-pages.ts`.

## Build and check

1. Update the existing cases first. In `apps/dashboard/src/screens/printers-screen.test.ts`, expect the previously denied row’s action to read **Pair**, **Emparejar** or **Aparella** (Catalan and Valencian). Restore the locale and keep the number-tap and Deny assertions. Pin both rendered pending states in English in `apps/print-agent/src/setup-page.test.ts` and in Spanish in `apps/print-agent/src/i18n/address-label.test.ts`. Run the Dashboard and print-agent commands below and see the wording assertions fail on the old text.
2. Set Part 6’s `printers.join_review`, `join_dialog_title`, `join_waiting_title`, `join_none` and `pairing_hint` in `apps/dashboard/src/i18n/strings.ts` (English/Spanish) and `apps/dashboard/src/i18n/strings/printers.ts` (Catalan/Valencian). Follow `devices.pair` in each locale. The setup steps already insert the row’s action label. Keep **Deny**, **Previously denied** and **Add an agent**.
3. In `apps/print-agent/src/i18n/setup-page.ts`, set `waiting` to “Waiting to be paired.” / “Esperando el emparejamiento.” and `verification` to “Waiting to be paired. Number:” / “Esperando el emparejamiento. Número:”. With a number, `matchCode` says “In the dashboard, press Pair next to this agent, then tap this number.” / “En el panel de control, pulsa Emparejar junto a este agente y luego pulsa este número.” Keep A1879’s lost-pairing refusal and **Join a new network**. In the `print-agents` sections of `apps/server/src/guide/{en,es}/printers.md`, name **Add an agent** before **Pair**, then say to tap the number on the Dashboard.
4. Run all three commands and compare both rendered guide instructions with their screens. Send Lane P light and dark before/after screenshots of the changed views at 390 and 1440 px for the owner. Check English and Spanish wrapping. The drawings give context for the tab and plain-page shell. Keep screenshots outside Git and wait for the owner’s screenshot decision before landing. In `docs/backlog.md`, remove the completed print-agent wording from A1851.

```sh
pnpm --filter @waitron/dashboard exec vitest run src/screens/printers-screen.test.ts -t 'lists a waiting agent|previously denied agent|empty placeholder when|opens a row|accepts with the tapped|denies only'
pnpm --filter @waitron/print-agent-app exec vitest run src/setup-page.test.ts src/i18n/address-label.test.ts
pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts -t 'printers guide'
```

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-6--print-agents-say-pair-too-decision-11
