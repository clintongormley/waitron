import { parseDecimalInput } from "@waitron/ui";

export function marginInput(text: string): string | null | undefined {
  const value = text.trim();
  if (value === "") return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(parseDecimalInput(value) ?? "");
  if (!match) return undefined;
  const whole = String(Number(match[1]));
  if (Number(whole) > 100 || (Number(whole) === 100 && Number(match[2] ?? 0) > 0)) return undefined;
  return match[2] === undefined ? whole : `${whole}.${match[2]}`;
}

export const sameMargin = (a: string, b: string) => {
  const left = marginInput(a),
    right = marginInput(b);
  return left === undefined || right === undefined
    ? a.trim() === b.trim()
    : (left === null ? null : Number(left)) === (right === null ? null : Number(right));
};
