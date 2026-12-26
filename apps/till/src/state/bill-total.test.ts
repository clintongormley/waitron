import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import {
  discountedTotalOut,
  editedOrderTotal,
  openBillTotal,
  savedOrderTotal,
} from "./bill-total.js";

const linesSum = decimal("20.00");

describe("openBillTotal", () => {
  it("takes the box's total for an open bill", () => {
    const shown = { status: "open", total: "18.00", revision: 7 } as const;
    expect(openBillTotal(linesSum, shown)).toBe("18.00");
  });

  it("keeps the lines' sum when the screen has no bill for the order", () => {
    expect(openBillTotal(linesSum, undefined)).toBe("20.00");
  });

  it("keeps the lines' sum for a bill that is no longer open", () => {
    for (const status of ["placed", "settled", "abandoned"] as const)
      expect(openBillTotal(linesSum, { status, total: "18.00" })).toBe("20.00");
  });
});

describe("savedOrderTotal", () => {
  const box = { total: "18.00", revision: 7 };
  const held = { persisted: true, dirty: false, revision: 7 };

  it("takes the box's total while the basket holds the saved order as the box answered it", () => {
    expect(savedOrderTotal(linesSum, box, held)).toBe("18.00");
  });

  it("keeps the lines' sum once the basket is edited", () => {
    expect(savedOrderTotal(linesSum, box, { ...held, dirty: true })).toBe("20.00");
  });

  it("keeps the lines' sum once the basket's revision has moved past the box's read", () => {
    expect(savedOrderTotal(linesSum, box, { ...held, revision: 8 })).toBe("20.00");
  });

  it("keeps the lines' sum for an unsaved basket, or one the box gave no figure for", () => {
    expect(savedOrderTotal(linesSum, box, { ...held, persisted: false })).toBe("20.00");
    expect(savedOrderTotal(linesSum, undefined, held)).toBe("20.00");
  });
});

describe("discountedTotalOut", () => {
  const held = { persisted: true, dirty: false, revision: 7, boxTotal: { revision: 7 } };

  it("waits for the box's total of a discounted order changed, or saved, since the box gave it", () => {
    expect(discountedTotalOut(held, ["half"])).toBe(false);
    expect(discountedTotalOut({ ...held, dirty: true }, ["half"])).toBe(true);
    expect(discountedTotalOut({ ...held, revision: 8 }, ["half"])).toBe(true);
    expect(discountedTotalOut({ ...held, boxTotal: undefined }, ["half"])).toBe(true);
  });

  it("never waits for an order with no discount", () => {
    expect(discountedTotalOut({ ...held, dirty: true }, [])).toBe(false);
    expect(discountedTotalOut({ ...held, dirty: true }, undefined)).toBe(false);
  });
});

describe("editedOrderTotal", () => {
  const box = { total: "18.00", revision: 7 };
  const held = { persisted: true, revision: 7, savedSum: decimal("20.00") };

  it("takes the box's total, moved by what the lines' sum moved since the save", () => {
    expect(editedOrderTotal(decimal("25.00"), box, held)).toBe("23.00");
    expect(editedOrderTotal(decimal("12.00"), box, held)).toBe("10.00");
    expect(editedOrderTotal(linesSum, box, held)).toBe("18.00");
  });

  it("keeps the lines' sum once the basket's revision has moved past the box's read", () => {
    expect(editedOrderTotal(decimal("25.00"), box, { ...held, revision: 8 })).toBe("25.00");
  });

  it("keeps the lines' sum for an unsaved basket, one with no saved sum, or one the box gave no figure for", () => {
    expect(editedOrderTotal(decimal("25.00"), box, { ...held, persisted: false })).toBe("25.00");
    expect(editedOrderTotal(decimal("25.00"), box, { ...held, savedSum: undefined })).toBe("25.00");
    expect(editedOrderTotal(decimal("25.00"), undefined, held)).toBe("25.00");
  });
});
