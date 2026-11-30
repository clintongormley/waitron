# A1570 · Quiet inheritance in the dashboard menu screens

Managers can see what a blank menu field uses and can enter the same amount or wording to fix it
for this menu. Reuse `wt-input`, `wt-price-input`, `fallbackAsInherited` and `inheritedValue`.
Keep the existing fallback order, save requests and stored values.
[Owner’s design](../specs/2026-11-24-inherited-values-design.md).

1. In `apps/dashboard/src/widgets/set-menu-dishes.ts`, pass **Included** as the blank Surcharge
   hint. In `set-menu-dish-choices.ts`, use the same hint for a blank variant surcharge when the
   dish is included. When the dish has a surcharge, use `inheritedValue` so the blank variant
   field shows that amount with the arrow. In `set-menu-dishes.test.ts` and
   `set-menu-dish-choices.test.ts`, first check the visible and spoken cues on the native inputs.
   Keep the save assertions for blank and fixed amounts, including fixing an amount equal to the
   dish’s. The dishes stay grouped by the product’s course since A1515-5 (#4514) retired the chooser.
2. In `apps/dashboard/src/widgets/menu-patch-dialog.ts` and `set-menu-terms-form.ts`, turn on
   `fallbackAsInherited` for fields already given a fallback. In `section-details-form.ts`, enable
   it just for the customer-name fields in the shared menu and section dialog. Keep the internal
   name prompt and the included-folder form’s filled names. In `menu-patch-dialog.test.ts`, check
   that an empty customer name shows its resolved text with the arrow, editing it stages the typed
   value, and a folder-fixed language keeps its disabled explanation. In `set-menu-terms-form.test.ts`,
   check the name cue and keep the existing create payload. In `section-details-form.test.ts`, keep
   every fallback-as-you-type assertion and check the inherited cue where the old test checked the
   placeholder. Run the changed Dashboard browser tests red then green. The Structure price
   column already shows the muted, upright usual price without an arrow, as the design calls for.
3. Add `scripts/inherited-value-wording.test.ts`. Check the design’s English and Spanish phrases
   in the Dashboard, Till, Setup and venue-service string tables. List the kept wording by
   catalogue, language and key, including the address copy switch, the default kitchen station,
   the drawer comparison and the paper colour hint. Scope each exception to its existing text so
   the same key can still catch added inheritance wording. Run with root Vitest and temporarily
   put a forbidden phrase into each language in a disposable copy to show the guard catches it.
4. Update `apps/server/src/guide/{en,es}/products.md` in the existing menu, section and set-menu
   guidance and remove A1570 from `docs/backlog.md`. Run Dashboard typecheck, the guide checks and
   `git diff --check`. Capture before and after in local receipts, in English and Spanish, light
   and dark, at phone and desktop widths. Show the child surcharge with and without an amount to
   inherit, the blank name beside a fixed name and the patch’s locked field where available. Send
   the pictures to Lane P through the watcher. Landing follows the recorded visual decision.

Estimate 20–45 product lines, 130–220 test lines including the guard, and up to 35 guide and
backlog lines. Use the existing browser fixtures and keep screenshots outside the commit.
