# A1844 · Open a filing case from its address

In **Sales and tax → Fiscal filing**, open a case in place or use the browser’s link menu,
Ctrl/Cmd-click or middle-click to open it in a new tab. A saved address opens the same case window
over its list. Back closes a case opened in place. Closing a saved case address leaves the list
open. This delivers the Filing cases row in [A1844](../specs/2026-12-04-items-open-as-links-design.md)
§5, using D1 and D2 as approved by the owner on 4 December 2026 (“yes and yes”, “i agree”).

**Current design.** Fiscal filing has no entry in DESIGN.md’s Current drawings. Use the list and
case window on main under the owner’s 7 December “Yes, until a look change” decision. Apply the
4 December List rows decision and A1844 §§4.1–4.3. Replace the duplicate **View** menu with the row’s
one link, as the spec requires one stop per row. Confirm this visible change with the watcher
before building, including whether it needs a drawing. The rest of the table and window use their
current layout.

**Pieces used.** Keep the `wt-data-table` table, paging, empty sentence and existing row label,
`wt-modal` case window, `wt-form-actions`, `wt-button` and current date and money formatters in
`packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts`. Use the table’s `rowHref`, its
own plain-click handler and `wt-notice` for an unavailable case. Reuse `UrlStateController`,
`DialogEntryHistory` and the existing draft coordinator from `packages/ui/src/`.

1. In `packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.test.ts`, first reproduce that
   the row has no real link and that a pasted case address leaves the window closed. Exercise a
   case on page two, a removed or unlisted case, a failed first read followed by a successful
   retry, and Close as well as browser Back. Preserve the blank-cell click and focus-return
   assertions. Implement the module-owned path `/fiscal-filing/case/<registroId>` with
   `encodePathSegment` and the shared history primitives in `dashboard/filing-case-address.ts`.
   The Dashboard shell already preserves module-owned path pairs through `keepUnlisted`. In
   `fiscal-filing-screen.ts`, resolve the address from the successful overview and select the
   case’s page before opening. If the requested case is absent from that result, clear its path
   and show “This filing case is no longer in the list.” and its Spanish equivalent in
   `dashboard/strings.ts`. Preserve the existing read retry and the address while that read fails.
2. In `fiscal-filing-screen.unsaved.test.ts`, cover Back with a dirty correction and confirm Keep
   retains the text and Discard closes the window. Keep the existing dismissal and send outcomes.
   Clear the case address on the existing successful or case-changed send paths, preserving their
   notices. In `apps/dashboard/src/dashboard-app.permission-continuation.test.ts`, exercise the
   real contributed route: someone with `report.export` can read it, someone without cannot make
   the overview request, and the existing administrator sign-in still carries the typed draft.
   `fiscal.remedy` continues to govern sending. Use the existing bounded overview, with no case
   endpoint or change to a record, a remedy request or what goes to AEAT.
3. Run the changed browser suites, the Dashboard module boundary and product-size guards, and the
   queue’s unchanged golden-hash, immutability, published-menu and till-refresh checks. Inspect the
   list and opened case at 390 and 1440 px, in both languages and themes. Try the browser’s own
   new-tab gestures. Update `docs/backlog.md` and `apps/server/src/guide/{en,es}/fiscal-filing.md`.
   Send the pictures and the List rows note about filing cases to Lane P.

Estimate 75–115 production lines added and 18–30 removed, 95–155 test lines added and 5–20
removed, and up to 15 guide and backlog lines. Keep `fiscal-filing-screen.ts` within its existing
1,500-line limit. Two whole-branch reviewers exercise the contributed route and guarded history.
