import { expect, it } from "vitest";
import { cardDeclineKey } from "./card-declines.js";

it("distinguishes a wrong PIN and a bank request to keep the card from an unknown decline", () => {
  expect(cardDeclineKey("incorrect_pin")).toBe("card.wrong_pin");
  expect(cardDeclineKey("lost_card")).toBe("card.keep_card");
  expect(cardDeclineKey("unknown")).toBeUndefined();
});
