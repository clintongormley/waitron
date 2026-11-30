# A1654 slice 3 · Wider translation coverage

Follow [design §4.7](../specs/2026-11-28-languages-and-translations-design.md#47-every-name-customers-see-decision-6)
and frames 6, 7 and 9. The watcher cleared two PRs on 29 November at 23:54 after Claude's review.
A1678 owns regional editing and C125 owns new kitchen wording.

## 3a · Courses and Set menu

A manager can see missing course names, filter the editor by Course or Set menu, open the owning
screen, and save names together. Use the existing menu queries and batch. In
`content-translation-candidates.ts` add active courses and give each set menu's existing root row
the `set_menu` kind. Keep the older menu gap helper's `menu_section` shape. Use the existing
batch name merge in `content-translation-writes.ts` for course names, with the live-course check
from `updateCourse` in `apps/server/src/kitchen.ts` and no writes to other course fields.

Keep `menu.manage` on Translations and require `venue.configure` for Courses. The menu and
translation routes use the same allowed kinds for counts, pages, direct reads and suggestions.
Check every edit before the batch writes. Keep Translate all venue-wide under its existing
permission and consent. Pair a set-menu root and its sections in `content-suggestion-collect.ts`,
reuse the v1 request, and keep the closed kind check in `packages/db/src/schema/menu/suggestions.ts`.
Keep the set-menu kind in the editor and in local refs. Send set menus as `menu` on the v1 wire,
as the watcher cleared on 30 November at 00:29. Verify the emitted body with the older v1 parser
and #1488's parser. The earlier release must already accept `course`. Check that an individual
failure after Cloud accepts the job preserves the other suggestions. Rebuild core's baseline,
name the venue reset in the PR, and run the migration guards.

Menu cases check count and paging, one set-menu root, a course disabled after read, and the job
body and reply. Server cases check role-specific reads and batch permission. Add the labels and
owning links in the existing editor and check them in Chromium. Update both guides, the design
system, products notes and backlog. Estimate 300–400 added product and 180–250 test lines plus
the generated migration. Use two run-it reviews for permissions, the migration and the Cloud
contract. Compare light and dark at 390 and 1440 px for Lane P and the owner's built-screen decision.

## 3b · Images and reasons

A manager can count and edit Image library names and Voids and comps reasons in the same editor.
Widen `WaitronModule.contentTranslations` in `module.ts` so Media and Adjustments supply their
kind, bounded name query, writer, permission and link through composition. Keep query bookkeeping
in Menu and take available kinds from active contributions. Retire `gaps()`,
`listImageTranslationGaps` and the old gap note in `docs/backlog/menu.md` in this PR. Use the
file name to identify an unnamed image, and count it as missing once in each base language.
Preserve existing validation and revision changes. Translate all uses the v1 kinds accepted by
the Cloud release boxes use. An image with no saved source name stays for manual entry.

Menu tests cover module rows and a stale name refusing a mixed batch. Media tests cover the
image revision after a translation save. Route and browser tests cover the owning permission
and new kinds, links and counts. Update both guides and the backlog. Estimate 350–500 added
product and 180–250 test lines plus the generated migration. Use two run-it reviews and the
same built-screen checks.
