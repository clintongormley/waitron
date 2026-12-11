# A1997 · Move guests when splitting a table

On 11 December at 16:26 the watcher recorded the owner's decision after they saw the built screen.
The owner said “delete the T8 takes 1 dish and T7 keeps the rest”, chose “Drop the ask (Recommended)”
for the price preview, and chose “T8 takes from T7 (Recommended)” for guest counts.

- Keep the bill and dish picker and its note when loose dishes go to a new bill. Use the existing
  “in menu” treatment for dishes included in a set menu.
- Plus on the leaving table takes one guest from the staying table while it has guests to give.
  Minus gives one back. The staying table's own count is still editable on its own.
- Keep the existing Split request and validation. Remove the Split table preview backlog entry.

The Split panel uses the [current drawings](../../../DESIGN.md#current-drawings) for the table menu
and wide placement (9 December), the approved set-menu treatment `sm-ab` (27 November), and the
existing `wt-count-row`, shared price formatting and `set-menu-presentation.ts`. Check the panel at
390 and 1024 px in both themes and languages, and show it after two presses of the leaving table's plus.
