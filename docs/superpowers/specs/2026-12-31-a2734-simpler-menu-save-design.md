# A simpler menu Save (A2734)

> **2027-01-01:** the owner reversed the answer that the box should not check for things the screen never sends. The
> checks come back in section 6 of the [A2763 design](2027-01-01-a2763-menu-code-tidy-up-design.md).

Status: approved by the owner, 31 December 2026, in the logic map review (owner chat). Changes
[the menu editor design](2026-11-24-menu-editor-redesign-design.md), section 4, and points 2 and 3 of
[the Save request plan](../plans/2026-11-25-k-menu-structure-save.md).

Saving a menu on the Structure tab makes 81 decisions and can refuse for 21 reasons
(`packages/menu/src/menu-structure-save.ts`). Fifteen of those reasons cannot happen from the screen.
This removes the ones listed here. A person saving a menu sees no difference, except in the one case
under "The draft's names win".

## What the owner decided

The owner read four suggestions on the logic map page and answered here:

- Asked "Should the box check for things the screen never sends?": **"no"**. The cost shown was that a
  wrong menu could be saved instead of refused if somebody later breaks the screen, and that it would
  still need publishing before customers saw it.
- Asked "If a language is switched off while someone has a menu open, should Save keep the stored names
  in that language or use the ones in the open draft?", the owner quoted "use the ones in the open
  draft" and wrote **"this"**.
- **"do all three suggestions: Send the menu as the tree it already is / Stop checking for things the
  screen can't send / Save section names exactly as the draft has them"**.

The fourth suggestion, deleting the older one-change-at-a-time menu requests in
`apps/server/src/menu-sections-routes.ts`, was not in that answer. The owner approved it later the same
day: asked "shall I also queue deleting the twelve old menu actions that no screen uses?", **"y"**. It is
A2735, a pull request of its own after A2734; see the last section.

## 1. Send the menu as a tree

Today `MenuStructureSaveInput` has `rootMembers` and a flat list of `sections`, and the box checks that
the list joins up again. Instead each row says what it is, and a section carries its own rows:

- a dish: its row id and product id;
- a set menu: its row id and menu id;
- one of this menu's sections: its row id, section id, internal name, names, photo, colour, and rows;
- an included menu: its row id, which menu, and its folder settings, always present.

The exact type names are the builder's. The type must make these impossible to write: a section with no
place or two places, folder settings on another kind of row, and an included menu without them.
`prices` stays a list beside the tree.

- A refusal's `params.field` gives the path through the tree. The screen still puts the message on the
  same row or price, at any depth.
- **A request in the old shape is refused, never read as an empty menu.** A tab left open across the
  upgrade would otherwise wipe the menu. Test this. The old shape gets no other support.

## 2. Stop checking for what the screen can't send

These refusals go, with the tests that exist only for them:

- the menu is a set menu;
- a section belongs to another menu, or is listed or placed twice;
- a row is listed twice, or belongs to another menu;
- a dish is really a variant;
- a set menu or included menu that does not exist, or is the wrong kind;
- folder settings on the wrong kind of row;
- a section that cannot be reached from the top;
- a price that is listed twice, is not for a dish, or is for another dish's variant.

One rule replaces the lookups: **a row or price whose product, variant, set menu or menu is not there,
or is deleted, is left out and named to the person**, as deleted ones are today.

The database still refuses several of these by itself. Checked on 31 December against the migrated
schema: a repeated row id, another menu's row id or section id on a new row, a menu's own top list named
as a section, a row pointing at nothing, a repeated variant price, and a price for another dish's
variant. It accepts a section inside itself, so that check stays. It also accepts a variant placed as a
dish, which nothing else would stop; that is the cost the owner accepted.

## 3. The draft's names win

Save stores a section's names, and an included menu's folder names, as the draft has them, in every
language. The rule of 25 November that kept the stored names for languages switched off goes, with
`retainedNames` and the lookups only it needs (`heldMembers`, if nothing else uses it). Names are
still checked and trimmed. Languages switched off are still accepted.

Both edit windows keep names in languages they do not show (`section-details-form.ts`;
`folderOverridesFrom` in `include-folder-presentation.ts`), so editing another name does not lose them.
Keep a test that shows this from the window to the saved menu. Other screens that merge names
(products, extras, options, units, kitchen) are not changed.

The one visible effect: someone changes a translation and switches that language off while another
person has the menu open. The older translation comes back when that person saves.

## What stays

- Refused: a menu that is deleted or does not exist; a menu that would end up inside itself; the same
  dish, set menu or included menu twice in one list; a name, photo or colour that is not accepted; a
  price that is not a proper price.
- Left out and named: anything deleted meanwhile, a price on a dish that gained variants, and a price on
  a dish no longer on the menu.
- One request, all or nothing. The last Save wins. Section, row and price identities survive a move. A
  removed section keeps its button on the Home page, marked as missing. Menus that include this one are
  updated.

## Build notes

One pull request: the shared type, the route, the save, and the screen's draft and error placement
change together. It changes a contract between packages, so it takes the full review. It touches no
migration, no stored data and nothing fiscal. No open pull request touched these files on 31 December.

For each check removed, first confirm the screen cannot send it by reading `menu-structure-draft.ts` and
`menus-screen.ts`. If one turns out to be reachable, keep it and say so in the pull request. State the
number of decisions before and after there; the estimate is about 29 fewer.

There is nothing to draw: the screen does not change.

## A2735: delete the menu requests no screen uses

A separate pull request, after A2734 lands. The menu editor design (section 4) says the requests its Save
replaced "are removed once nothing calls them". The plan that retired the price requests left these out.

**These twelve go** from `apps/server/src/menu-sections-routes.ts`, all under `/management-api`:

- `POST /sections/:id/sections`
- `GET`, `PATCH` and `DELETE /sections/:id`
- `GET` and `POST /sections/:id/members`
- `POST /sections/:id/members/move-in`
- `POST /section-members/remove`
- `POST /sections/delete`
- `PUT /sections/:id/members/:memberId/position`
- `PUT /sections/:id/members/:memberId/folder`
- `POST /sections/:id/members/:memberId/replace`

**These two stay:** `POST /sections/:id/members/products` (Products, Add to menus) and
`DELETE /sections/:id/members/:memberId` (removing a dish from a set menu).

With them go:

- their methods in `apps/dashboard/src/api/menu-api.ts`, including `placeSetMenu`, which nothing calls;
- their entries in `apps/server/src/cloud-remote-management.ts`, `packages/diagnostics/src/path-patterns.ts`
  and `docs/developers/product-categories.md`;
- the functions only they use: `listMembers`, `updateSection`, `deleteSection`, `deleteSections`,
  `moveMembersInto`, `moveMember`, `replaceMember`, `setIncludeFolder`, and the request readers left
  without a caller.

Product code still needs `createSectionIn` (demo data), `addMember` (new products, demo data),
`readSection` (inside `createSectionIn`), `addProducts`, `removeMember` and `removeMembers` (deleting a
menu).

Several test files set up menus with the functions that go. They use Save, or a small helper in
`packages/menu/test/`. Product code is not kept for tests. A rule that only an old request's test covered,
and that Save still has, gets a Save test before the old one is deleted.

How this was checked on 31 December: a text search of the dashboard, till, setup and customer menu apps,
the packages' screens and the Waitron Cloud repository found no caller, by name or by address. Repeat it
before deleting. By the logic map's count it removes about 62 decisions and 20 refusals. No screen
changes.
