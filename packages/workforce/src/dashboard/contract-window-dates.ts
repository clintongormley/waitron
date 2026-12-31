import type { ContractDraft } from "../contract-draft.js";
import { applyFrom, inForce, type Dated } from "../dated-changes.js";

export type Terms = ContractDraft["terms"][number];

export function contractFor(contracts: readonly ContractDraft[], today: string) {
  const index = contracts.findIndex((row) => !row.endDate || row.endDate >= today);
  return index < 0
    ? { index: contracts.length - 1, current: false }
    : { index, current: contracts[index]!.startDate <= today };
}

export function datedContract(
  contract: ContractDraft,
  startDate: string,
  endDate: string | null,
): ContractDraft {
  const first = inForce(contract.terms, startDate) ?? contract.terms[0]!;
  const later = contract.terms.slice(contract.terms.indexOf(first) + 1);
  return {
    ...contract,
    startDate,
    endDate,
    terms: [
      { ...first, startsOn: startDate },
      ...later.filter((row) => !endDate || row.startsOn <= endDate),
    ],
  };
}

export function withTerms(
  contract: ContractDraft,
  day: string,
  edit: Omit<Terms, keyof Dated | "differences"> & Partial<Pick<Terms, "differences">>,
): ContractDraft {
  const { differences } = inForce(contract.terms, day)!;
  return { ...contract, terms: applyFrom(contract.terms, day, { differences, ...edit }) };
}
