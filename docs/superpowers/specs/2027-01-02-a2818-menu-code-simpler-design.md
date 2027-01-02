# A2818: the menu code, simpler, and two faults in Preview

2027-01-02. A2763 removed the repeated code in `packages/menu`. This is the other half of that pass: what could be simpler, what is done twice, and special code for rare cases. The product files had theirs in A2788, and translations wait
until A2736 is finished.

## What the owner decided

1. **A menu that includes another one still says it has changed when the included menu has changed, and Preview says why:** "if an included menu has changed then the whole menu needs to be republished, so we should report that the Dinner menu has
   changed. but in the preview we can just mention that the included menu "Drinks" has changed."
2. **Publishing stays refused while an older version is scheduled:** "Leave it, also because you may have made other changes intended for Friday's menu which shouldn't go live before then. For this we have the emergency patch functionality".
   Recorded in `docs/backlog/menu.md`, with the first decision.
3. **An extras list or options list can't be deleted while a live or scheduled menu has it,** the same rule as for a product.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/menu-rest/work/found/` on the owner's Mac: `structure.json` and `document.json`. Read them with `simplify/show-findings.py <file>`. `document[0]` is the first entry. Lines are as of e636f9476c.
The readers **ran nothing**, and their line counts are estimates. I opened `structure[0]`, `[1]`, `[3]`, `[10]` and `document[0]`, `[2]`, `[4]` in the code and found them right. The builder opens every place again.

"Run" below means `simplify/menu-rest/probe-row.test.ts` and `probe-included-home.test.ts`, with controls; copy them into `packages/menu/src`. Output: `probe.log`.

## Rules for every pull request

- Small, and each stands on its own. Existing assertions stay, except those for behaviour removed here.
- A fault gets a failing test first. If that test passes, there is nothing to fix.
- Never delete the only check on an incoming request.
- Where a part claims fewer reads, show the number of statements before and after.

## 1. Preview

- **The wrong dish is marked** (run): sell Chips as a dish and also as an extra of a dish higher up the menu, change the photo or name of Chips, and click that change. The other dish is marked.
- The cause is a second, field-by-field comparison of the two documents, used only to pick one row (`document[0]`, about 500 lines). `diffEntries` already knows the place: let it put one target on each change. **Carry the size's id,** so that a
  change to one size still marks that size's row.
- **"No changes to list."** (run): with decision 1, Preview lists an included menu as changed when its own mark differs and no other change listed comes from it. Suggested words: "Included menu Drinks has changed." Keep `includedMenuHashes`: it is how
  Preview knows. An included menu inside an included one names the one directly in this menu.
- Delete what Preview does for products deleted while on a live menu: `product.on_live_menu` already refuses that (`document[1]`, about 95 lines).
- Delete the fallback for versions published before prices said where they came from (`document[9]`). Nothing before go-live is carried forward.

## 2. Lists on a live menu

- Refuse deleting an extras list or an options list that a live or scheduled menu has, with the menus named, reusing the product's check and words (`document[10]`). Today the tills stop offering it within seconds.
- Then `missingLists` and its two reads go from every check a till makes for menu changes. An import may still bring such a menu: refuse it there, or show that it can't.

## 3. Reads that are thrown away

- **Opening a counter order with unsent dishes** works out every extras list and keeps only the options (`structure[0]`). Keep the three things its entry lists: inactive lists dropped, unavailable labels dropped, no default that names a dropped label.
- **The menu price list** reads every dish's extras and options and uses none, twice for each Save of a menu (`structure[1]`).
- Saving one supplement reads the whole set menu twice (`structure[4]`).
- Sections are read twice for every menu built (`document[5]`), the mark is worked out twice (`document[6]`), live menus have two readers (`document[7]`), and each set menu is sorted again on every read (`document[11]`).
  For `document[7]`, say what happens with more live menus than the 32 it remembers.
- A menu's top list is looked up just before the structure that holds it (`structure[7]`).

## 4. Code for things that can't happen

- The second kind of "Each" unit (`structure[3]`). Test fixtures create it; they use the real one instead.
- A menu that includes a deleted menu (`document[8]`), and a category that loops or has no name (`document[4]`). For both, **the import refuses it first**, because that is the only way in; then the later checks go. Today a loop is accepted and every dish under it is refused at
  the till (read only). Keep the bound on the walk.
- Several members removed at once (`structure[5]`), and "last changed" after an import (`structure[6]`).

## 5. Shorter ways to do the same

- Extras and options read by list, not by product and back (`structure[2]`, about 70 lines). Full review: it prices extras.
- `structure[9]`, `[10]`, `[11]`, `[12]`, `[13]`, `[14]` and `document[12]`. **For `structure[11]`, compare the stored sums of the same sales before and after:** filed sales pass through that code, though no sum changes.
- Removing a dish from a set menu sends the id it already has (`structure[8]`). If a colleague has removed it already, the list refreshes, as today.
- `PATCH /management-api/menus/:id/items/:itemId` on an ordinary menu changes a price without an entry in the activity log. No screen sends it. Either use `withMenuPrices` there, or accept only set menus.

Leave what both files mark LEAVE.

## Who lands it

Nothing here decides or files tax. Full review for part 2, for `structure[2]` and `[11]`, and for the import's checks in part 4. The watcher lands the rest. **For the owner before landing:** a picture of Preview with the included menu's line, and of the refused
delete.

## Order

1 and 2 first, in either order, because a person notices them. 3 next. 4 and 5 last. #8334 changes three files of `packages/menu`: check it first. Put each merged commit in the watcher's done note: the logic map counts code as simplified from those commits.
