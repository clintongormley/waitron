# A2099 · Leave cooking point blank unless the venue chose a default

## Reuse search

`rg 'defaultLabelId|publishedDefaultLabelId|effectiveDefaultLabelId|option_labels' apps packages`
found the shared helper. Keep `option_labels.is_default` for the venue’s preference and use
`effectiveDefaultLabelId` only when serving or refreshing menus. Demo explicitly selects
Medium (`packages/country-es/src/demo/menu.ts:76`). The module contract already allows null
(`packages/module/src/module.ts:308`).

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Keep Menu Add ([till §5](../specs/2026-11-26-till-handheld-redesign-design.md), 26 Nov), Options `b3` frame 10 ([§4](../specs/2026-12-09-phone-order-screen-quieter-design.md), 9 Dec, replaces `till/f` 1), `m2b`, `m2e`, `m3a–f` surfaces (10 Dec) and equal boxes (16 Dec).
- Keep Dashboard `modifiers-look-*` ([§3](../specs/2026-11-28-extras-and-options-pages.md), 28 Nov). [9 Dec §4](../specs/2026-12-09-phone-order-screen-quieter-design.md) overrides 28 Nov §3.4’s automatic first pick.
- Design rule change: Options starts with no Default radio selected. A sold-out default stays checked and greyed out.

## Pieces used

Keep the Default radios in `apps/dashboard/src/widgets/option-list-form.ts`. In
`apps/till/src/widgets/`, keep `dish-options-panel.ts`, `dish-choice-groups.ts` and
`packages/ui/src/components/wt-{dialog,full-screen-panel,top-bar,dish-facts,choice-tile,stepper,input,foot-button-bar,button}.ts`.
Build after A2097. It owns first-press feedback.

## One change, tested first

Run `pnpm --filter @waitron/<package> exec vitest run <files>` before and after each change.
See the unwanted pick fail the new checks, then pass every changed suite.

1. **Save only a named answer.** In `packages/menu/src/{option-contract,options}.test.ts` and
   `apps/server/src/menu-api.test.ts`, expect omitted or null to save and read back null.
   Set a real preference in the stale-save test. Keep it through sell-out. Allow choosing
   the first label or clearing with null. In `option-contract.ts` return the
   validated id or null. Drop the fallback comparison in `options.ts`. Still refuse another
   list’s label or an active list with no available answer.
2. **Leave Default empty.** In `apps/dashboard/src/widgets/option-list-form{,.save-state}.test.ts`
   check add, reopen, reorder and submitted values. Save stays disabled on opening.
   Remove `#keepDefault` from the form. Keep a sold-out preference checked and disabled.
   Deleting that label clears the preference. No new Clear button.
3. **Never substitute Rare.** Test absent, withdrawn and deleted defaults once in `packages/menu/src/option-default.test.ts`. Check publication in `menu-document.test.ts` and restoration in till `state/menu-refresh.test.ts`. Keep `publishedDefaultLabelId` so only the named answer
   returns when available again. In `packages/menu/src/option-default.ts` return null instead
   of searching for another label. Both ordinary and set menus use
   `menu-document.ts:859–923` and `state/zone-offer-index.ts:91–94`.
4. **Add needs an answer.** In till `widgets/modifier-picker.test.ts` check no selected tile.
   First Add focuses the group, shows A2097’s error and adds nothing. After a pick, Add
   records just that answer once. Check Done on a draft missing a newly attached choice.
   If either path misses A2097’s feedback, connect it in `modifier-picker.ts` to the same
   “Cooking point — choose one” message and focus handling.
   Keep saved answers on reopen, the empty-list refusal, sizes and extras unchanged.

## Other readers and existing venues

`offered-modifiers.ts` keeps the preference at publication. `menu-navigation.ts` compares ids.
The till’s `api/menu-api.ts` filters labels and `widgets/modifier-picker.ts` skips null.
In `apps/server/src/`, `working-order-pricing.ts` passes answers to `modifier-selection.ts`.
Rerun `{modifier-selection,set-menu-send,kitchen-print,receipt-language}.test.ts` for
`options.label_required` and the recorded answers used by set menus, kitchen and receipts.
For Cloud import, extend `configuration-transfer.test.ts`’s Milk case. Expect null on a second
list and Oat’s new id on Milk. The box copies flags and remaps ids
(`packages/{menu,provisioning}/src/configuration-transfer.ts`).

Old automatic and deliberate defaults share one flag (`options.ts:220`). Both still preselect
when published and available, including after import. Radios cannot clear a saved choice.
Existing lists keep their saved pick (pre-production). No migration or rewriting of orders.
Before pictures, use a fresh lane-only test venue. Create and publish a cooking list without
selecting a radio. Also check the demo with Medium sold out, then restore its availability.

Update `packages/shared/src/menu-document/{modifier-list-types,menu-document-types}.ts` comments,
`docs/developers/modifiers.md`, `docs/backlog/{menu,till}.md` and `apps/server/src/guide/{en,es}/modifiers.md`.
Add a dated pointer at §3.4 of the 28 Nov spec. Estimate production +15/−32 lines, tests +100/−80, test support +0/−0.
For equal minimum and maximum above one, check “choose 2.” in the picker and update all four translations (watcher 23:16).
Capture the new and sold-out Options forms and a blank group at 390 and 1024 px, English and Spanish, light and dark, outside Git.
READY FOR LANE P. Lane E lands after P passes and CI is green.
