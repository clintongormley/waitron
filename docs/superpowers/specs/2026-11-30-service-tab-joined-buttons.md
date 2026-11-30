# Service tab: joined buttons, and a zone's followed value

Status: approved by the owner, 2026-11-30. "yes" to converting the tab; "b" for the design, chosen
from mock-ups drawn with the real `wt-segmented-control` (option B below). Both answers are in
Claude session `3c883439-db76-48df-abbf-575aa61d2769`
(`~/.claude-waitron/projects/-Users-clintongormley-workspace-repos-waitron/3c883439-db76-48df-abbf-575aa61d2769.jsonl`):
"yes" at 19:10:18 UTC, quoting the question "Should I convert that tab too, which means first
teaching the joined buttons to show a followed value?", in the `/land-branch` command for #4793; "b"
at 19:22:53 UTC, the reply to "Which do you want, A or B?".

## Why

The design system's Forms rule "Choose a setting's control by the question it asks" (owner,
2026-11-30, landed in #4793) says a setting that picks one of two or three named ways is a
`wt-segmented-control` (joined buttons), so every choice shows without opening anything. The
station editor follows it. `dashboard-service-settings-fields`
(`packages/venue-service/src/dashboard/service-settings-fields.ts`), which draws a department's
Service tab and the zone editor's service fields, still offers these choices as dropdowns. The rule
names it as an older form that breaks the rule.

The zone editor is the hard part. A zone can follow its department, so each of its choices has
three states: follow, or fix one of the values. The inherited-values rule (A1570,
[2026-11-24-inherited-values-design.md](2026-11-24-inherited-values-design.md)) requires that
following looks different from fixing a value that happens to equal the department's, with the
"↳" arrow and no other words. Joined buttons had no way to show that.

## Decisions

1. **The department's Service tab.** How orders start, When counter service is used, How it sells
   and Starts as become joined buttons. Labels, options and their order stay as today. Print a
   numbered collection ticket stays a switch.
2. **The zone editor.** The same fields, and Print a numbered collection ticket (Print / Don't
   print), become joined buttons whose first button is **↳ Inherit** (Spanish **↳ Heredar**).
   Choosing it stores `null`, which follows the department, as the dropdown's Inherit row does
   today. Any other button fixes the value, including one equal to the department's.
3. **Option B: the followed value is outlined.** While Inherit is chosen, the button holding the
   department's current value is drawn with a ring (see How it looks). It is not selected: Inherit
   is. While the zone fixes a value there is no ring, and the department's value is not shown, as
   with a closed dropdown today.
   Option A, a first button naming the value ("↳ Inherit: Table service"), was turned down: it
   repeats the value and wraps to three lines on a phone in Spanish.
4. **Screen readers.** The Inherit button's name is its label, "Inherit". The arrow is hidden. While
   Inherit is chosen, the control's description adds the followed value and the caller's suffix,
   for example "Table service, inherited" (Spanish "heredado"; `routing.inherited` already holds
   the word). This matches `wt-combobox`'s `inherited-suffix`. The ringed button stays unchecked
   (`aria-checked="false"`).
5. **`packages/ui` holds no words.** The caller passes the Inherit label and the suffix, as with
   `wt-combobox`. `venue-service` needs one new string pair for the bare "Inherit" / "Heredar".
   `scripts/inherited-value-wording.test.ts` must still pass.
6. **Nothing else changes.** Stored values, the wire, the server, what a department or zone means,
   which fields show when (`takeawayVat`, `follows`, the paid-when hint), and the field errors.

## The primitive

A proposal; the lane may refine the names, keeping the behaviour.

- `wt-segmented-control` accepts a first option shaped like `wt-combobox`'s inherit row:
  `{ value: "", label, inherited: true }`. It draws the `inherit` `wt-icon` (`size="sm"`,
  `aria-hidden`) before that option's label, as `wt-combobox`'s `renderIcon` does.
- A property naming the value in force while Inherit is chosen (proposed `inheritedValue`) puts
  the ring on that option's button. If no option holds that value, no button is ringed.
- `inherited-suffix`, as on `wt-combobox`, feeds decision 4's description.
- Keyboard: the arrow keys move across Inherit like any other button, and Enter or Space chooses it.

## How it looks

Frames: `~/waitron-campaign-shared/mockups/2026-11-30-service-tab-joined-buttons/` (never
committed): `mock-en-1280-light.png`, `mock-es-390-light.png` and `mock-en-390-dark.png`, each
showing option A above option B. Build option B. `render-mockups.test.ts.txt` is the throwaway
Vitest browser file that drew them. It faked the arrow with a "↳" character at reduced opacity and
the ring with an inset `box-shadow`. The build uses the real icon and tokens, as below.

- **Inherit button:** an ordinary joined button. The `inherit` icon sits before the label, one
  `--wt-space-1` gap, in the button's own text colour: `--wt-color-text-muted` while unselected,
  the selected ink while selected. Never a lowered opacity.
- **Ringed (followed) button:** background unchanged (the unselected surface), label in
  `--wt-color-primary-text`, and a 2px ring in `--wt-color-primary` inside the button's edge. It
  must not be mistaken for keyboard focus, which is `--wt-focus-ring` drawn outside with
  `--wt-focus-offset`. Draw it with something forced-colours mode keeps, such as a border or an
  inset outline, not `box-shadow`, which forced colours removes. Its width must not change the
  button's size or move its neighbours.
- **Selected buttons:** as today (`--wt-segmented-selected-fill` and `--wt-segmented-selected-ink`).
- **Width:** the control keeps its natural width at 1280px. At 390px, labels wrap inside their
  buttons. The Spanish frame shows at most two lines a button, and no word is broken.
- **Both themes:** the dark frame shows the ring and the label holding their contrast.

## Tests the build needs

- `wt-segmented-control`:
  - a token-painting case for the ring and the icon colour, in both themes;
  - axe cases in `wt-segmented-control.a11y.test.ts` with Inherit chosen and a ring shown, both
    themes;
  - a forced-colours case for the ring;
  - the description with the suffix, and keyboard over the Inherit button;
  - no ring once a value is fixed, and none when no option holds the inherited value.
  The `ui` package's mutation floor (90) applies.
- `venue-service`: `service-settings-fields.test.ts`, `department-settings.test.ts`,
  `zone-edit-dialog.test.ts` and `zone-edit-dialog-policy.test.ts` query these fields as
  `wt-combobox` today. Keep every behavioural assertion: Inherit saves `null`, a fixed equal value
  saves the value, Save state and unsaved-change prompts. Add a case that Inherit rings the
  department's value and that fixing a value removes the ring. Add a readability case at 390px in
  Spanish, like the station editor's, that every button's text fits.

## Docs

- `docs/developers/design-system.md`:
  - the `wt-segmented-control` paragraph gains the inherit option and the ring;
  - **Inherited values** gains a joined-buttons paragraph beside the combobox one;
  - the Forms rule drops "older forms, such as a department's Service tab, …".
- Guides, English and Spanish: check every guide that describes the zone editor's service fields
  for dropdown wording, and say **Inherit** follows the department where the guide explains a
  zone's fields.
- Each screen PR shows the built zone editor and Service tab beside the frame, at 390px in light
  and dark.
