# A1655 slice 3 · Show a thumbnail in the shared delete dialog

The Image library will be able to place a thumbnail next to the name of the photo it is about to
remove, using the same dialog as the other screens. This slice provides that shared control. The
[Image library design](../specs/2026-11-28-image-library-design.md) §4.4 and §8 give the layout and
checks. The library screen will supply the photo, its 72 × 72 size, its wording and the links that
explain where it is used. The screen and customer-menu crops have separate slices.

## Shared dialog

- Add an optional named `media` slot to the target row in
  `packages/ui/src/components/wt-delete-dialog.ts`. Use it where the full dialog already prints
  `impact.target.name`, in both the ready and refused states. Place the thumbnail on the leading
  side and allow a long name to wrap. Use the existing spacing and corner-radius tokens. Keep the
  same spacing for a dialog without a thumbnail. Reuse `wt-modal` for the named native dialog and
  retain its Cancel focus, refusal and confirmation behavior. The photo beside its own name uses
  an empty `alt` attribute.
- Start with `wt-delete-dialog.test.ts`. Mount the full dialog with a slotted image and a long
  name, then assert that the image is assigned to `media`, that the image and name sit side by
  side within the dialog and that a custom spacing and radius token changes the painted result.
  The slot assertion should fail on main. Keep the existing summary, refusal and focus assertions.
  Add the thumbnail to the open ready and refused cases in `wt-delete-dialog.a11y.test.ts` in
  both themes and keep a plain dialog in the matrix.
- Run `pnpm --filter @waitron/ui exec vitest run src/components/wt-delete-dialog.test.ts
  src/components/wt-delete-dialog.a11y.test.ts src/components/wt-delete-dialog.escape.test.ts`.
  Look at the dialog with and without the thumbnail at 390 and 1440 in light and dark, including
  a long name. The comparison against the full photo-delete frames belongs to the Image library
  screen slice, where the photo, copy, actions and layout are together.
- Document the slot on the `wt-delete-dialog` entry in `docs/developers/design-system.md` and
  update A1655's backlog entry. Keep `wt-file-input` as it is. Its only product caller with
  `compact` outside the Image library is the labelled certificate field in
  `packages/fiscal-verifactu/src/dashboard/certificate-diagnosis.ts`, alongside the passphrase.
  It uses the file chooser as a form field. Design §4.8 calls for a compact restyle only if
  another screen uses it as a button.

Estimate 20–35 production lines and 25–45 test lines. This slice changes the shared dialog inside
`@waitron/ui` and adds no wire or database changes.
