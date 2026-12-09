/** Where the till draws the Counter's Paid pane, beside the menu, at window sizes it docks at; a phone
 * on its side (`LANDSCAPE_PHONE`) never docks it. */
export const COUNTER_PAID_PANES = [
  { window: { width: 1000, height: 481 }, pane: { left: 581, top: 0, width: 419, height: 416 } },
  { window: { width: 1024, height: 768 }, pane: { left: 605, top: 0, width: 419, height: 703 } },
  { window: { width: 1280, height: 800 }, pane: { left: 861, top: 0, width: 419, height: 735 } },
] as const;
