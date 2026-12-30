import { ENVIRONMENT_VARIABLES, readVariable, type EnvironmentVariableName } from "@waitron/shared";
import { loadKeyRing } from "@waitron/credentials";
import { keyRingVariables, readBoxFilesStrictly, UnreadableKeys } from "./box-env.js";
import { isUnset } from "./env-value.js";

const SECRET_NAMES = (Object.keys(ENVIRONMENT_VARIABLES) as EnvironmentVariableName[]).filter(
  (name) => ENVIRONMENT_VARIABLES[name].secret,
);

/**
 * A shorter secret is likely to match ordinary log text (a PIN inside a timestamp), and each masked
 * match would show what it is.
 */
const SHORTEST_MASKABLE = 8;

function secretValues(env: Readonly<Record<string, string | undefined>>): string[] {
  const values: string[] = [];
  for (const name of SECRET_NAMES) {
    const value = readVariable(env, name);
    if (!isUnset(value)) values.push(value);
  }
  return values;
}

/**
 * The secret values in `baseEnv` and in the box files' own variables, and every value read from
 * those files since it was called, so a key replaced since is still masked. Resolves even when a
 * box file exists but cannot be read; each call then rejects, because what that file held is
 * unknown. Otherwise each call reads the files again and rejects when one cannot be read.
 */
export async function boxSecrets(
  baseEnv: NodeJS.ProcessEnv,
  stateDir: string,
  mayHaveSales?: () => Promise<boolean>,
): Promise<() => Promise<readonly string[]>> {
  const known = new Set(secretValues(baseEnv));
  let configured = !isUnset(readVariable(baseEnv, "WAITRON_NODE_ID"));
  const remember = async (inspect?: typeof mayHaveSales) => {
    const files = await readBoxFilesStrictly(stateDir);
    for (const value of secretValues(files)) known.add(value);
    configured ||= !isUnset(readVariable(files, "WAITRON_NODE_ID"));
    if (configured || inspect) {
      try {
        loadKeyRing({ ...files, ...keyRingVariables(baseEnv) });
      } catch {
        if (configured || (await inspect?.())) throw new UnreadableKeys();
      }
    }
  };
  let unread: { error: unknown } | null = null;
  try {
    await remember();
  } catch (error) {
    unread = { error };
  }
  return async () => {
    if (unread !== null) throw unread.error;
    await remember(mayHaveSales);
    return [...known];
  };
}

/**
 * Replaces every spelling of each secret with `***`: raw, JSON-escaped once and twice, and
 * URL-encoded. Overlapping and touching matches become one `***`, so no part of either shows.
 * Null when a secret is too short to mask without showing where it is.
 */
export function secretMask(secrets: readonly string[]): ((text: string) => string) | null {
  if (secrets.some((secret) => secret.length < SHORTEST_MASKABLE)) return null;
  const spellings = new Set<string>();
  for (const secret of secrets) {
    const once = JSON.stringify(secret).slice(1, -1);
    spellings.add(secret);
    spellings.add(once);
    spellings.add(JSON.stringify(once).slice(1, -1));
    spellings.add(encodeURIComponent(secret));
  }
  return (text) => {
    const spans: [number, number][] = [];
    for (const spelling of spellings) {
      for (let at = text.indexOf(spelling); at !== -1; at = text.indexOf(spelling, at + 1)) {
        spans.push([at, at + spelling.length]);
      }
    }
    spans.sort((a, b) => a[0] - b[0]);
    let masked = "";
    let shown = 0;
    let spanEnd = -1;
    for (const [start, end] of spans) {
      if (start > spanEnd) masked += `${text.slice(shown, start)}***`;
      spanEnd = Math.max(spanEnd, end);
      shown = spanEnd;
    }
    return masked + text.slice(shown);
  };
}
