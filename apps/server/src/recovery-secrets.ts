import { ENVIRONMENT_VARIABLES, isUnset, type VariableSpec } from "@waitron/shared";
import { loadBoxEnv } from "./box-env.js";

const SECRET_NAMES = Object.entries(ENVIRONMENT_VARIABLES as Record<string, VariableSpec>)
  .filter(([, spec]) => spec.secret)
  .map(([name]) => name);

/** The set values of every variable the environment inventory marks secret. */
export function secretValues(env: Readonly<Record<string, string | undefined>>): Set<string> {
  const values = new Set<string>();
  for (const name of SECRET_NAMES) {
    const value = env[name];
    if (!isUnset(value)) values.add(value);
  }
  return values;
}

/**
 * The secret values in `baseEnv` and in the box's own files, read again on every call. The files
 * are read on their own as well as under `baseEnv`, because the merge keeps only the environment's
 * value, and a file holding a different one would otherwise go unmasked.
 */
export function boxSecrets(
  baseEnv: NodeJS.ProcessEnv,
  stateDir: string,
): () => Promise<readonly string[]> {
  return async () => [
    ...new Set([...secretValues(baseEnv), ...secretValues(await loadBoxEnv({}, stateDir))]),
  ];
}

/**
 * Every occurrence of each secret, raw or in its JSON-escaped spelling, replaced by `***`. Longest
 * first, so a secret containing another is masked whole.
 */
export function maskKnownSecrets(text: string, secrets: readonly string[]): string {
  const spellings = new Set<string>();
  for (const secret of secrets) {
    if (secret === "") continue;
    spellings.add(secret);
    spellings.add(JSON.stringify(secret).slice(1, -1));
  }
  let masked = text;
  for (const spelling of [...spellings].sort((a, b) => b.length - a.length)) {
    masked = masked.split(spelling).join("***");
  }
  return masked;
}
