# A1655 slice 3 · Shared photo delete dialog controls

The Image library needs its approved delete windows for unused and in-use photos, using the same
shared dialog as other screens. This slice gives `wt-delete-dialog` the controls both windows need.
The [approved design](../specs/2026-11-28-image-library-design.md) §4.4 and §8 define the result.
On 28 November at 21:07 CET the watcher called this the owner's approved design and pointed to
that spec's approval record. At 21:24 CET the watcher cleared the shared-control hold after #4612.
Lane E checked the later A1647 diff: it restyles the refusal heading. A1649 does not edit the dialog.

## Dialog contract

- In `packages/ui/src/components/wt-delete-dialog.ts`, add a `media` slot on the leading side of
  the full dialog's target row and an optional `copy.targetDetail` for the muted line below the name.
  Keep `[data-target]`, allow the name to wrap and let the empty slot take no space. The library will
  size and round its own 72 × 72 thumbnail using the design's radius token, and use `alt=""` beside the name. The
  summary-copy dialog still names the target in its heading and has no target row.
- Add optional `closeOnly`, default false. In that mode place the existing Cancel button at the
  trailing end with `copy.cancel` providing its visible name. Focus it after rendering if the open
  dialog enters Close-only and removes the focused Delete button. Render only `blocked-detail`
  under the target row in place of refusals, impact lists, irreversible copy and alternative
  guidance. Omit both other actions. Retain `wt-modal`, its dismissal and existing events.
- The screen slice will use the existing `getImage` and delete response's `uses`, make a plain
  target from the image id and name with empty impact lists, and set `closeOnly` from whether
  those uses are present. Reuse the existing `#usage` links and delete handler's uses check. When
  the delete response finds new uses, update `closeOnly` and `copy` together so the heading, detail
  line and Close label describe the current state.

## Checks and scope

- Write failing cases in `wt-delete-dialog.test.ts` for the media assignment, wrapped name and
  token-driven gap. Verify the target starts at the leading edge with an empty slot. For a ready
  dialog that becomes Close-only with Delete focused, assert the updated heading and linked detail,
  removal of both other actions, and focus on Close in the trailing slot. Keep the ordinary refused
  dialog's disabled Delete and existing focus tests. In
  `wt-delete-dialog.a11y.test.ts`, exercise an unused thumbnail with empty alt and a Close-only
  thumbnail with a link in both themes. Run those suites and `wt-delete-dialog.escape.test.ts`
  with `pnpm --filter @waitron/ui exec vitest run` and the three paths under `src/components/`.
- View both cases at 390 and 1440 in light and dark, with a long name. The screen slice compares
  the finished windows with frames f4 and f5. Document the dialog contract and both new axe states
  in `docs/developers/design-system.md`, and record this slice in `docs/backlog.md`.
- Keep `wt-file-input` as it is. The other compact product use in `certificate-diagnosis.ts` is
  a labelled certificate field beside the passphrase. §4.8 applies when a caller uses it as a button.
  The Image library screen slice updates the design system's description of compact usage. Customer
  menu crops also have their own slice.

Estimate 45–70 production lines and 45–75 test lines. The shared contract gets two branch reviews.
