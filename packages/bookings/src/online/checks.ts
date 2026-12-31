import { isRecord } from "@waitron/venue-service";

export type Check = (value: unknown) => boolean;
export type Checks = Readonly<Record<string, Check>>;

export const whole =
  (min: number, max: number): Check =>
  (value) =>
    Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** The first field that fails its check, or that has none. */
export function wrongField(value: object, checks: Checks): string | undefined {
  const fields: Record<string, unknown> = { ...value };
  return Object.keys({ ...checks, ...fields }).find(
    (field) => !Object.hasOwn(checks, field) || !checks[field]!(fields[field]),
  );
}

export const passes =
  (checks: Checks): Check =>
  (value) =>
    isRecord(value) && wrongField(value, checks) === undefined;
