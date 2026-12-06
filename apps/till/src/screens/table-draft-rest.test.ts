import { describe, expect, it } from "vitest";
import type { OrderLine } from "../state/working-order.js";
import { restOfDraft } from "./table-draft-rest.js";
import type { SubmitDraftDetail } from "./till-table-order-screen.js";

const line = (name: string) => ({ quantity: "1", product: { name } }) as unknown as OrderLine;

describe("restOfDraft", () => {
  it("keeps the other lines in their groups, renumbered, and drops a group left empty", () => {
    const [soup, steak, flan, coffee] = ["Soup", "Steak", "Flan", "Coffee"].map(line);
    const detail = {
      sent: [soup!, steak!, flan!, coffee!],
      lines: ["soup", "steak", "flan", "coffee"] as unknown as SubmitDraftDetail["lines"],
      groups: [
        { release: "fire" as const, lineIndexes: [0, 1] },
        { release: "hold" as const, lineIndexes: [2], afterGroupId: "g-1" },
        { release: "hold" as const, lineIndexes: [3] },
      ],
    };
    expect(restOfDraft(detail, [soup!, coffee!])).toEqual({
      sent: [soup, coffee],
      lines: ["soup", "coffee"],
      groups: [
        { release: "fire", lineIndexes: [0] },
        { release: "hold", lineIndexes: [1] },
      ],
    });
  });
});
