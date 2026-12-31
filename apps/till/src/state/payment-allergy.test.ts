import { expect, it, vi } from "vitest";
import type { TableAllergy } from "../screens/table-allergy.js";
import { payWholeAfterAnswer } from "./payment-allergy.js";

const refusal = { code: "allergy.unanswered", partyId: "p-1" };
const prepared = (answer: string | null) => ({
  revision: 3,
  current: () => true,
  read: () => ({ snapshot: { answer } }),
});

it.each([
  ["the refusal names no party", { code: "allergy.unanswered" }, "none"],
  ["the allergy question is still unanswered", refusal, null],
])("does not send the payment again when %s, and says the refusal", async (_, error, answer) => {
  const allergy = { prepare: async () => prepared(answer) } as unknown as TableAllergy;
  const send = vi.fn().mockRejectedValue(error);
  await expect(payWholeAfterAnswer(allergy, "wo-1", () => true, send)).rejects.toBe(error);
  expect(send).toHaveBeenCalledOnce();
});
