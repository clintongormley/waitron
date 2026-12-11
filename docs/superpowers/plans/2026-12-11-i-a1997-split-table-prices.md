# A1997 · Move guests when splitting a table

On 11 December at 16:26 the watcher recorded the owner's decision after they saw the built screen.
The owner said “delete the T8 takes 1 dish and T7 keeps the rest”, chose “Drop the ask (Recommended)”
for the price preview, and chose “T8 takes from T7 (Recommended)” for guest counts.

- Keep the bill and dish picker. Use the existing “in menu” treatment for dishes included in a set
  menu. At 17:38 the owner asked to remove the “Single dishes go on a new bill” line.
- For a party with a count when Split opened, plus on the leaving table takes a guest while the
  staying table has any, and minus gives one back, even after the last guest left. With a party
  that started without a count, the leaving table counts its own guests (watcher, 11 December
  16:57 and 17:06). The staying table's count is still editable on its own.
- Keep the existing Split request and validation. Remove the Split table preview backlog entry.

The Split panel uses the [current drawings](../../../DESIGN.md#current-drawings) for the table menu
and wide placement (9 December), the approved set-menu treatment `sm-ab` (27 November), and the
existing `wt-count-row`, shared price formatting and `set-menu-presentation.ts`. Check the panel at
390 and 1024 px in both themes and languages, and show it after two presses of the leaving table's plus.
