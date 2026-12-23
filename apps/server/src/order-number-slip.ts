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
  dishes: string[];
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
    const print = (text: string) => {
      for (const line of wrapText(prepareText(text), builder.grid.columns)) builder.line(line);
    };
    print(name);
    print(formatClockTime(wantedAt, timeZone));
    builder.align("left");
    for (const dish of dishes) print(dish);
  }
  return builder.feedAndCut(cut).bytes();
}
