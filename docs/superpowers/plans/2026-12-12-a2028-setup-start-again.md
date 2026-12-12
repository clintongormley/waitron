# Start again when setup cannot verify the database (A2028)

An installer whose setup stopped after saving its trading settings and then lost `venue.db` can use the existing warned Start again once the box can establish that the saved settings belong to that unfinished setup. See [A1159](../../backlog/self-service-refusals.md#a1159-some-setup-databases-the-box-cannot-read-still-refuse-start-again). This route is pending the watcher's decision on the evidence below.

**Current design.** Use the repair page on main under [DESIGN.md, Screens with no approved drawing](../../../DESIGN.md#screens-with-no-approved-drawing), owner decision 7 Dec 2026. A1384 supplies the cause-specific refusal. Keep that page and its available choices as drawn.

**Pieces used.** The repair page in `apps/setup/src/setup-app.ts` uses `wt-button` (`packages/ui-core/src/components/wt-button.ts`), `wt-form-actions` (`packages/ui-core/src/components/wt-form-actions.ts`) and its existing missing-database warning, checkbox and Cancel. `initial-owner-strings.ts` supplies the messages below. Reconnect and any secure-connection link stay available where already shown. Recover from backup uses the same confirmation before it opens the restore screen.

| State | Current result and proposed outcome |
| --- | --- |
| The box cannot open `venue.db` | `setup.not_ready` / `unreadable`. Keep the refusal because the box cannot count sales and fiscal records. |
| `venue.db` exceeds 128 MiB | `setup.not_ready` / `too-large` at strict capture. Keep the existing per-file repair limit, which bounds the bytes read for each opening and closing fingerprint. Setup admission uses its own SQLite read. |
| The read is damaged and a rollback journal is present | `setup.not_ready` / `unreadable`. Keep the refusal. A journal from another database makes the private copy of an intact database with an invoice appear damaged in the existing control. |
| A present database has a hot rollback journal | Start again refuses `setup.not_ready` / `unreadable` when the initial inspection is `unknown` despite a successful private-copy read with setup rows. Keep this refusal. The reader also checks the main file and keeps the larger protected counts, but that second read discards damage and so may return zero for evidence it could not read. |
| `venue.db` is missing and `state/trading.env` survives | `setup.not_ready` / `unexpected` today. Offer the existing missing-database warning and confirmation only for the interrupted publication described below. Keep the refusal where the setup or settings cannot establish that case. |
| `node.db` is damaged | `setup.not_ready` / `unreadable`. Keep the refusal because the box cannot verify that the saved identity and keys belong to this setup. |

The page currently says “This box cannot read some of this setup’s files, so deleting it is not offered” for `unreadable`, “This setup holds more than Start again can check, so deleting it is not offered” for `too-large`, and “This box finds files or data it does not expect, so deleting this setup is not offered” for `unexpected`.

- [ ] In `apps/server/src/first-setup-interrupted-completion.test.ts`, start with the lost-database refusal after interrupted publication. Expect a summary and a confirmed wipe that removes the settings. Run it red before changing the action. Keep the existing finished, pre-activation and invoice refusals. Add a mismatched node and a surviving venue WAL refusal, with files intact.
- [ ] In `apps/server/src/first-setup-resolution.ts`, use the captured `state/trading.env` bytes with `parseEnvFile` and `readVariable`. With a missing database, allow the existing disk and marker checks to include that file only for a `committed` or `publication` setup whose frozen node matches the saved `WAITRON_NODE_ID` and whose venue WAL and rollback journal are absent. First setup writes settings before marking itself complete, and `reconcileFirstSetupBeforeMode` blocks trading in those two states. Reuse the locks, disk checks, node check, missing-database acknowledgement and restartable deletion. Run the server cases and current setup browser confirmation and Cancel cases.
- [ ] In `apps/server/src/first-setup-start-again-held-journals.test.ts`, pin the remaining refusals at the action with the existing real hot-journal fixture and a readable database over 128 MiB. Check the code, cause and unchanged files. Keep the existing copy-reader and fingerprint checks at their own layers.
- [ ] In `docs/backlog.md` and `docs/backlog/self-service-refusals.md`, narrow A1159 to the verified remaining cases. Add a dated pointer in `docs/backlog/setup.md` beside the earlier decision. Check the links and `git diff --check`.

Expected size is about 30 production lines, 75 test lines and 20 backlog lines beyond this plan. Reuse the existing page and wire fields. A1161, keys and fiscal identity, and the repair size limit are separate decisions.
