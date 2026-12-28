import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { html, type ReactiveControllerHost, type TemplateResult } from "lit";
import { focusFirstInvalid } from "./interactive.js";

/**
 * Joins the non-empty messages a space apart; unlike formMessage, this does not render the message.
 * A template among them keeps its markup, such as a link.
 */
export function bottomMessage(...parts: (string | null)[]): string;
export function bottomMessage(
  ...parts: (string | TemplateResult | null | undefined)[]
): string | TemplateResult;
export function bottomMessage(
  ...parts: (string | TemplateResult | null | undefined)[]
): string | TemplateResult {
  const kept = parts.filter(
    (part): part is string | TemplateResult => !!part && part !== EMPTY_REQUIRED,
  );
  if (kept.every((part) => typeof part === "string")) return kept.join(" ");
  return html`${kept.map((part, i) => (i === 0 ? part : html` ${part}`))}`;
}

export class FormFeedback {
  attempted = false;
  #dismissed = new Set<string>();
  readonly #editedNumbers = new Set<string>();
  readonly #leftNumbers = new Set<string>();
  readonly #host: ReactiveControllerHost;

  constructor(host: ReactiveControllerHost) {
    this.#host = host;
  }

  reset(): void {
    this.attempted = false;
    this.#editedNumbers.clear();
    this.#leftNumbers.clear();
    this.newRefusal();
  }

  /**
   * The caller decides when a new refusal arrived, using its own property's change check. With no
   * keys every dismissal ends; with keys only theirs do.
   */
  newRefusal(...keys: string[]): void {
    if (keys.length === 0) this.#dismissed.clear();
    for (const key of keys) this.#dismissed.delete(key);
    this.#host.requestUpdate();
  }

  shows(key: string): boolean {
    return !this.#dismissed.has(key);
  }

  dismiss(...keys: string[]): void {
    for (const key of keys) this.#dismissed.add(key);
    this.#host.requestUpdate();
  }

  press(...keys: string[]): void {
    this.attempted = true;
    this.dismiss(...keys);
  }

  editNumber(key: string): void {
    this.#editedNumbers.add(key);
  }

  leaveNumber(key: string): void {
    if (!this.#editedNumbers.delete(key) || this.#leftNumbers.has(key)) return;
    this.#leftNumbers.add(key);
    this.#host.requestUpdate();
  }

  forgetNumber(key: string): void {
    this.#editedNumbers.delete(key);
    this.#leftNumbers.delete(key);
  }

  moveNumber(from: string, to: string): void {
    this.forgetNumber(to);
    if (this.#editedNumbers.delete(from)) this.#editedNumbers.add(to);
    if (this.#leftNumbers.delete(from)) this.#leftNumbers.add(to);
  }

  checksNumber(key: string): boolean {
    return this.attempted || this.#leftNumbers.has(key);
  }

  validation(
    errors: Record<string, string>,
    numberKey?: (field: string) => string,
  ): Record<string, string>;
  validation<T extends string>(
    errors: Partial<Record<T, string>>,
    numberKey?: (field: T) => string,
  ): Partial<Record<T, string>>;
  validation<T extends string>(
    errors: Partial<Record<T, string>>,
    numberKey: (field: T) => string = (field) => field,
  ): Partial<Record<T, string>> {
    if (this.attempted) return errors;
    return Object.fromEntries(
      (Object.keys(errors) as T[])
        .filter((key) => this.#leftNumbers.has(numberKey(key)))
        .map((key) => [key, errors[key]]),
    ) as Partial<Record<T, string>>;
  }

  remaining<T>(errors: Record<string, T>): Record<string, T> {
    return Object.fromEntries(Object.entries(errors).filter(([key]) => this.shows(key)));
  }

  message(
    errors: Record<string, string | undefined>,
    fieldKeys: ReadonlySet<string>,
    fixFields: string | ((count: number) => string) = "",
  ): string {
    const count = fieldKeys.size;
    const fieldMessage =
      count === 0 ? null : typeof fixFields === "string" ? fixFields : fixFields(count);
    return bottomMessage(
      ...Object.entries(errors)
        .filter(([key, message]) => message && !fieldKeys.has(key))
        .map(([, message]) => message!),
      fieldMessage,
    );
  }

  async focus(root: ParentNode): Promise<HTMLElement | null> {
    await this.#host.updateComplete;
    return focusFirstInvalid(root);
  }
}
