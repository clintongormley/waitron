import { ENVIRONMENT_VARIABLES, readVariable, type EnvironmentVariableName } from "@waitron/shared";
import { readBoxFilesStrictly } from "./box-env.js";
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
 * The secret values in `baseEnv` and in the box files' own variables, and every value this
 * function has read from those files before, so a key replaced since is still masked. Each call
 * reads the files again and rejects when one exists but cannot be read.
 */
export function boxSecrets(
  baseEnv: NodeJS.ProcessEnv,
  stateDir: string,
): () => Promise<readonly string[]> {
  const known = new Set(secretValues(baseEnv));
  const remember = async () => {
    for (const value of secretValues(await readBoxFilesStrictly(stateDir))) known.add(value);
  };
  const first = remember();
  first.catch(() => {});
  return async () => {
    await first.catch(() => {});
    await remember();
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
