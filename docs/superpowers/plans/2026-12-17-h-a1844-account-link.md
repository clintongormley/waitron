# A1844 · Open Account settings… in another tab

## Reuse search

- `rg -n 'onProfile|profileOpen|/profile'` in `apps/dashboard/src/` found the existing modal
  and history in `dashboard-app.ts:2568,2852–2898`. Keep both. Share the click handler from
  My hours and My schedule (`account-menu.ts:98–114`). Leave `canOpen`, `aria-current` and
  `onPage` specific to those pages.
- Searching `packages/ui/src/` and [Shared pieces](../../developers/shared-pieces.md#helpers)
  for `leftToBrowser`, `data-own-click` and `itemEditLink` led to `app-links.ts` for gestures.
  `itemEditLink` is for links directly in `wt-row-actions`. Here `wt-menu-row` wraps the
  button beside Help, as it does for My hours. Keep its icon and button styling.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [Shell §8](../specs/2026-11-26-dashboard-sidebar-and-account-menu-design.md),
  26 Nov 2026, `shots/nav-a1606-` frames 5, 7 and 10. For menu rows the newer
  [Account §5](../specs/2026-12-11-a2010-account-section-design.md) wins, 11 Dec 2026,
  `mockups/2026-12-11-a2010-account-section/png/` frames `d1-dash-account-menu` and `d2-dash-details`.
- [A1844 §2, D1 and D2.6](../specs/2026-12-04-items-open-as-links-design.md) sets the behaviour
  in words, 4 Dec 2026. Leave Edit (`d2b`) inside the same window and Sign-in (`d3`) untouched.

## Pieces used by file

- Keep `packages/ui/src/components/{wt-row-actions,wt-menu-row,wt-help-tooltip}.ts` for the
  popup, row and badge. Use `packages/ui-core/src/components/wt-button.ts` in link mode
  with the same `menu-account` icon and translated label.
- `dashboard-app.ts` and `screens/profile-screen.ts` keep the window, tabs and footer from
  `packages/ui/src/components/{wt-modal,wt-tabs,wt-form-actions}.ts`.

## Finish line and files

You can copy the **Account settings…** link or open it in a second tab. The new tab
shows **Your details** over your usual landing page. Close leaves you there. Say in the PR that
`/profile` carries no underlying page. A plain click still opens over the current page.

1. In `dashboard-app.help.test.ts`, extend **“with help on, the account menu shows a badge beside Account settings”**.
   Keep the badge checks. Replace line 393’s button lookup with one named link to `/profile`.
   Spy on `history.pushState` for one push on plain click. Add **“Account settings leaves Ctrl-click to the browser”**.
   Check the click reaches the outer listener uncancelled before cancelling it there.
   The original address stays put and the modal stays closed.
2. Run `pnpm --filter @waitron/dashboard exec vitest run src/dashboard-app.help.test.ts`.
   See the missing anchor fail. In `account-menu.ts` add `href="/profile"` and `data-own-click`
   to the existing button. Share the adjacent handler locally. Return for `leftToBrowser`,
   otherwise prevent default and call `onProfile`. Rerun to green. No routing changes.
3. Run all of `dashboard-app.test.ts`, `dashboard-app.help.test.ts`, `dashboard-app.unsaved-changes.test.ts`
   and `dashboard-app.profile-unsaved.test.ts` for navigation and draft protection. Keep
   `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts`,
   `apps/server/src/till-api.sell-published.test.ts` and `apps/till/src/till-app-menu-refresh.test.ts` green.
   Explain how to copy the link in `apps/server/src/guide/{en,es}/staff.md#own-account` and update
   `docs/backlog/dashboard.md` A1844. Flag the nested Help row distinction to Lane P with the pictures.

**Pictures for Lane P and the PR.** Compare menu and new tab with `d1` and `d2` at 390 and
1024 px, English and Spanish, light and dark. Check focus, Enter then Back, Ctrl/Cmd-click,
middle-click, right-click → Open in new tab and Copy link. Keep pictures out of Git.

**Estimate** · Production +12/−6 lines. Tests +25/−1 lines.
