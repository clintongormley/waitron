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
  const current = inForce(contract.terms, day)!;
  return { ...contract, terms: applyFrom(contract.terms, day, { ...current, ...edit }) };
}

export function displayed(contract: ContractDraft, today: string) {
  return inForce(contract.terms, today) ?? contract.terms[0]!;
}

export function overlappingContract(
  rows: ContractDraft[],
  index: number,
  starts: string,
  ends?: string,
) {
  return rows.find(
    (item, i) =>
      i !== index && (!ends || ends >= item.startDate) && (!item.endDate || item.endDate >= starts),
  );
}

export function restoreChange(
  drafts: ContractDraft[],
  stored: ContractDraft[],
  day: string,
  submitted: ContractDraft[],
) {
  const saved = stored.find((c) => c.terms.some((row) => row.startsOn === day));
  const row = saved?.terms.find((term) => term.startsOn === day);
  if (!row || !saved) return;
  const contract = drafts.find((c) => c.id === saved.id);
  const dates = submitted.find((c) => c.id === saved.id);
  if (!contract || !dates || day < dates.startDate || (dates.endDate && day > dates.endDate))
    return;
  const terms = contract.terms.filter((term) => term.id !== row.id && term.startsOn !== day);
  terms.push(row);
  terms.sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  return drafts.map((c) => (c === contract ? { ...c, terms } : c));
}
