function canonical(tag: string): string | undefined {
  try {
    return new Intl.Locale(tag).baseName;
  } catch {
    return undefined;
  }
}

export function matchLanguage(
  preferences: readonly string[],
  offered: readonly string[],
): string | undefined {
  const choices = offered.map((tag) => ({ tag, canonical: canonical(tag) }));
  for (const preference of preferences) {
    const tag = canonical(preference);
    if (!tag) continue;
    let parent = tag;
    while (parent) {
      const exact = choices.find((choice) => choice.canonical === parent);
      if (exact) return exact.tag;
      const end = parent.lastIndexOf("-");
      parent = end < 0 ? "" : parent.slice(0, end);
    }
    const base = tag.split("-")[0];
    const related = choices.find((choice) => choice.canonical?.split("-")[0] === base);
    if (related) return related.tag;
  }
  return undefined;
}

export interface LocalePreference {
  readonly range: string;
  readonly weight: number;
  readonly index: number;
}

const base = (tag: string): string => tag.split("-")[0]!;
const within = (tag: string, range: string): boolean =>
  tag === range || tag.startsWith(`${range}-`);

export function matchLocale<T extends string>(
  preferences: readonly LocalePreference[],
  supported: readonly T[],
  fallback: T,
): T {
  const ranges = preferences.flatMap(({ range, weight, index }) => {
    const tag = range === "*" ? "*" : canonical(range);
    if (tag === undefined) return [];
    return [{ tag: tag === "ca-valencia" ? "ca-ES-valencia" : tag, weight, index }];
  });
  const wanted = ranges.filter(({ weight }) => weight > 0);
  wanted.sort((a, b) => b.weight - a.weight || a.index - b.index);
  const excluded = ranges.filter(({ weight }) => weight === 0);
  const choices = supported.flatMap((code) => {
    const tag = canonical(code);
    return tag === undefined ? [] : [{ code, tag }];
  });
  for (const { tag } of wanted) {
    const eligible = choices.filter((choice) => {
      if (tag === "*") {
        return (
          !excluded.some((range) => range.tag === "*" || within(choice.tag, range.tag)) &&
          !wanted.some((range) => base(range.tag) === base(choice.tag))
        );
      }
      return (
        base(choice.tag) === base(tag) &&
        !excluded.some(
          (range) =>
            within(choice.tag, range.tag) && !(within(tag, range.tag) && within(choice.tag, tag)),
        )
      );
    });
    if (tag === "*") {
      const choice = eligible.find(({ code }) => code === fallback) ?? eligible[0];
      if (choice) return choice.code;
    } else {
      // A language without its own offered tag prefers the least specialised regional form.
      eligible.sort((a, b) => a.tag.split("-").length - b.tag.split("-").length);
      const match = matchLanguage(
        [tag],
        eligible.map(({ tag: choiceTag }) => choiceTag),
      );
      const choice = eligible.find((entry) => entry.tag === match);
      if (choice) return choice.code;
    }
  }
  return fallback;
}
