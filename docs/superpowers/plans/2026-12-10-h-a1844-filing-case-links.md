# A1844 · Open a filing case from its address

In **Sales and tax → Fiscal filing**, open a case in place or use the browser’s native link menu,
Ctrl/Cmd-click or middle-click to open it in a new tab. A saved address opens the case window over
its list. Back closes a case opened in place. Close on a pasted address leaves you on the list.
This covers the Filing cases row in [A1844](../specs/2026-12-04-items-open-as-links-design.md) §5 and
D1–D2, approved on 4 December 2026 (“yes and yes”, “i agree”).

**Current design.** Use Fiscal filing on main under DESIGN.md’s 7 December rule for screens
without drawings. Its table follows Round 12, `option-report-A.png` (2 December). Apply A1844
§§4.1–4.3 and the 4 December List rows decision. The watcher cleared removing the single-action **View** menu on 11 December at 00:12.
Show the owner before-and-after pictures for the landing decision.
The unavailable notice uses the 8 December floating refusal and the 10 December “Always float it,
as on Orders” decision, recorded in the [A1912 plan](2026-12-10-a1912-remaining-saved-links.md).

**Pieces used.** Keep `wt-data-table` and its `rowHref`, paging, empty sentence and existing row
label, `wt-modal`, `wt-form-actions`, `wt-button` and current date and money formatters in
`packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts`. Use `ListRefusalActions` in the
table’s `row-refusal` slot. Reuse `UrlStateController`, `DialogEntryHistory` and the draft
coordinator from `packages/ui/src/`.

1. In `fiscal-filing-screen.test.ts`, first show that the row has no real link and a pasted
   case address opens nothing. Cover a page-two case, Back, Close, a missing case and a successful
   retry after a failed first read. Keep the whole-row click and focus-return assertions. Define
   `/fiscal-filing/case/<registroId>` with `encodePathSegment` and the module-owned path config in
   `dashboard/filing-case-address.ts`. Use the shell’s existing `keepUnlisted` for module paths.
   In `dashboard/index.ts`, keep history across screen replacements as Adjustment reasons does,
   with a ref to the current screen keyed by the shell’s permission continuation. If the watcher
   clears removing View, update its existing test selectors, including in `fiscal-filing-screen.a11y.test.ts`,
   and verify returning users’ saved column choices still work without the Actions column.
2. In `fiscal-filing-screen.ts`, open from the accepted address once the authorized overview
   returns, on the row’s current page. A carried draft for the same case wins and opens it once.
   Keep the address through load failure, retry and screen replacement. On a successful read
   without the case, clear the case path and use the EN/ES equivalent of “This filing case is no
   longer available.” The bounded list also uses that wording for cases outside the newest 200.
   Use `DialogEntryHistory.close` for dismissal and the current successful and case-changed send
   outcomes, preserving their notices and refresh. Use the existing `blocksNavigation` hook while
   a remedy is in flight so Back cannot drop its outcome. Cover dirty Back and Back during a held
   send in `fiscal-filing-screen.unsaved.test.ts` or the Dashboard shell test that owns the guard.
3. Mount the real contributed route in `dashboard-app.permission-continuation.test.ts`, whose
   current case tests use `/test-evidence`. With `report.export`, verify an in-place row open,
   administrator sign-in with typed text intact, then one-step Close. Without `report.export`, the
   shell takes its existing fallback and makes no filing request. `fiscal.remedy` still gates sending.
   This slice uses the existing 200-case overview. Case mentions on other surfaces, record and
   remedy handling, APIs and export are outside the slice.
4. Run the changed browser suites, Dashboard module and file-size guards, and the unchanged
   golden-hash, immutability, published-menu and till-refresh checks. Inspect the list and case
   in both themes and languages, at 390 and 1440 px, and use the browser’s new-tab gestures.
   Update `docs/backlog.md` and `apps/server/src/guide/{en,es}/fiscal-filing.md`. Send Lane P the
   pictures and note that the case rows have links. The DESIGN.md note about mentions stays open.

Estimate 95–145 production lines added and 18–30 removed, 110–170 test lines added and 8–25
removed, and up to 15 guide and backlog lines. Keep the address wiring in the helper so the screen
stays under 1,500 lines. Run two whole-branch reviews for the route permission and guarded history.
