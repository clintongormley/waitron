import { emitItem, type KitchenTicketItem } from "./kitchen-ticket.js";
import { formatClockTime } from "@waitron/shared";
import {
  collectionNumberRaster,
  esc,
  prepareText,
  wrapText,
  type EscSetting,
} from "@waitron/printing";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";

export interface CollectionBag {
  name: string;
  wantedAt: string;
  timeZone: string;
  language: string;
  dishes: Pick<KitchenTicketItem, "qty" | "name" | "modifiers">[];
}

export function formatOrderNumberSlip(
  input: { orderNumber: number; language: string; bag?: CollectionBag },
  layout: EscSetting,
  cut: "full" | "partial" = "full",
): Uint8Array {
  const builder = esc(layout);
  builder
    .init()
    .printArea(builder.grid.widthDots)
    .align("center")
    .line(kitchenTicketWords(input.language).collectionOrder)
    .bitmap(collectionNumberRaster(input.orderNumber, builder.grid.widthDots));
  if (input.bag) {
    const { name, wantedAt, timeZone, dishes } = input.bag;
    const heading = { bold: true, double: true };
    for (const line of wrapText(prepareText(name), Math.floor(builder.grid.columns / 2)))
      builder.line(line, heading);
    builder.line(formatClockTime(wantedAt, timeZone), heading).rule().align("left");
    for (const dish of dishes) emitItem(builder, dish, builder.grid.columns, input.language);
  }
  return builder.feedAndCut(cut).bytes();
}
