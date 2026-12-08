# A1913 · Shared Held badge on the till order

**Goal** — Staff see the same grey status badge on a held course in the order as elsewhere on the till. The course heading still tells them “held · fire later”, including through its accessible name. Fire and the timing control remain available where they are today.

**Current design**

- Order course heading, frames `d` and `af` (26 Nov), with `bi` (27 Nov) for selection. See [DESIGN.md, Current drawings](../../../DESIGN.md#current-drawings) and [till redesign §4](../specs/2026-11-26-till-handheld-redesign-design.md#4-the-order-screen) and [§14.2](../specs/2026-11-26-till-handheld-redesign-design.md#142-pieces-used-on-every-screen). The course word and position come from these drawings. The badge treatment comes from [one-of-each Round 4](../specs/2026-12-02-one-of-each-ui-design.md#round-4--status-badges-a1802), approved 2 Dec, and [DESIGN.md, Status badges](../../../DESIGN.md#status-badges), which calls for a neutral soft tint without an outline in ordinary themes.

**Pieces used**

- `packages/ui/src/components/wt-course-heading.ts` keeps the title, right-hand group and `mark` part. Compose it with `packages/ui/src/components/wt-lozenge.ts` for the passive `held` mark. The existing native timing button stays responsible for activation, and the existing sent-order actions use `packages/ui/src/components/wt-button.ts`. The label stays the one already passed by `draft-course-heading.ts` and `sent-orders.ts` in `apps/till/src/`. Scope ends at the passive Held mark.

**Build and checks**

1. In `packages/ui/src/components/wt-course-heading.test.ts`, make the existing passive Held case require `wt-lozenge[part="mark"]`, the existing words in the accessible heading and no duplicate announcement. Replace the old outlined-fill assertion with the neutral tint and absence of an ordinary outline. Watch the component check fail on the old markup. Render the shared badge for passive Held and scope the old `.mark.held` rule to the existing timing button. Leave the sent and sends-now cases, timing key action, layout and forced-colour checks in place.
2. In `apps/till/src/screens/till-table-order-screen.sent.test.ts` and `till-table-order-screen.current-orders.test.ts`, follow the mark by its `part` and retain the existing words, Fire and snooze assertions. Run both files with `pnpm --filter @waitron/till exec vitest run src/screens/till-table-order-screen.{sent,current-orders}.test.ts`. Run `pnpm --filter @waitron/ui exec vitest run src/components/wt-course-heading{,.a11y,.forced-colors}.test.ts`. The UI suite owns the badge and accessibility. Till tests keep the current order and reminder behaviour.
3. Extend `scripts/status-badge-styles.test.ts` only for the old bare `.mark.held` rule in `wt-course-heading.ts`. Run `pnpm exec vitest run scripts/status-badge-styles.test.ts` and restore the old selector in a disposable copy to show the guard flags it while accepting the timing button rule. Record the selector limit and the heading composition in `docs/developers/design-system.md` and `shared-pieces.md`.
4. Capture the actual till before and after at 390 and 1280 px in English and Spanish, light and dark. Compare the passive heading and its adjacent actions with `af` and the Round 4 reference. Check the longer Spanish words and the action fit at phone width. Send the comparison to Lane P. **Design rule change:** none, follows Status badges.

Expected diff about 12 production and 32 test/guard lines changed, plus the plan and catalogue notes. The repository backlog has no entry for this individual duplicate. The broader A1913 queue entry remains open.
