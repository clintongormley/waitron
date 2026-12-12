# Start again when setup cannot verify the database (A2028)

An installer can already confirm Start again for the damaged setup cases the box accepts. A2028 settles the remaining A1159 cases by recording why each still refuses. See [A1159](../../backlog/self-service-refusals.md#a1159-some-setup-databases-the-box-cannot-read-still-refuse-start-again).

**Current design.** Use the repair page on main under [DESIGN.md, Screens with no approved drawing](../../../DESIGN.md#screens-with-no-approved-drawing), owner decision 7 Dec 2026. A1384 supplies the cause-specific refusal. Keep that page and its available choices as drawn.

**Pieces used.** The repair page in `apps/setup/src/setup-app.ts` uses `wt-button` (`packages/ui-core/src/components/wt-button.ts`) for Start again, Recover from backup and Cancel, and `wt-form-actions` (`packages/ui-core/src/components/wt-form-actions.ts`) for confirmation actions and request errors. Reuse its existing warning, acknowledgement and refusal text from `apps/setup/src/screens/initial-owner-strings.ts`.

| State | Current result and proposed outcome |
| --- | --- |
| The box cannot open `venue.db` | `setup.not_ready` with `unreadable`. Keep the refusal because the box cannot count sales and fiscal records. |
| `venue.db` exceeds 128 MiB | `setup.not_ready` with `too-large` when capture reaches the strict size check. Keep the refusal because the box has no bounded opening and closing fingerprints to compare under the current limit. The limit covers repair capture. |
| The read is damaged and a rollback journal is present | `setup.not_ready` with `unreadable`. Keep the refusal because the damage leaves part of the evidence unread, and a journal from a different database can make the copy appear damaged. |
| A present database has a hot rollback journal | A private copy can roll back the journal. A refused `unreadable` inspection stays refused because a successful read of the rolled-back copy alone cannot establish what the original held. A foreign-journal case with an invoice is the control. |
| `venue.db` is missing and `state/trading.env` survives | `setup.not_ready` with `unexpected`. Keep the refusal because trading settings survive and there is no venue database to rule out sales or filings. |
| `node.db` is damaged | `setup.not_ready` with `unreadable`. Keep the refusal because the box cannot verify that its saved identity and keys belong only to the unfinished setup. |

- [ ] Reuse the current checks in `first-setup-start-again-held-journals.test.ts`, `first-setup-start-again-held-wipe.test.ts` and `first-setup-database-holdings.test.ts` in `apps/server/src`, plus the large-file case in `packages/provisioning/src/first-setup-resolution-inspection.test.ts`. Check the accepted damage control in `first-setup-start-again-held-damaged.test.ts`. Run the refusals and Cancel cases in `apps/setup/src/setup-app-wipe.test.ts` and `setup-app-resolution.test.ts` for what the person sees and what Cancel sends.
- [ ] Update `docs/backlog/self-service-refusals.md` with the observed reasons and reduce the A1159 summary in `docs/backlog.md` to the remaining limits. Leave A1161 for its own decision. Re-run any case cited by the edit and check the links and `git diff --check`.

Expected size is about 20 backlog lines beyond this plan and zero production or test lines. The scope is the repair path's current fingerprint limit, journal evidence, identity evidence and deletion checks.
