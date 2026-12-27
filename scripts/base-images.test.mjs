import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

const job = parse(readFileSync(".github/workflows/image-apt-cache.yml", "utf8")).jobs[
  "base-images"
];
const old = "a".repeat(64);
const changed = "b".repeat(64);
const commands = `
gh() {
  case "$1 $2" in
    "release view") if [[ -n $ERROR ]]; then echo "$ERROR" >&2; return 1; fi; echo v1.2.3 ;;
    "api --paginate") echo "$ISSUES" ;;
    "issue view") echo "$HISTORY" ;;
    "issue create"|"issue comment") echo "$*" ;;
    *) return 2 ;;
  esac
}
docker() {
  echo "$*" >&2
  case "$4 $6" in
    */waitron-tunnel:1.2.3*Provenance*) local uri=debian@trixie-slim ;;
    */waitron:1.2.3*Provenance*|*/waitron-print-agent:1.2.3*Provenance*) local uri=node@24.1.0-slim ;;
    "node:24.1.0-slim {{.Manifest.Digest}}") echo "sha256:$NODE_INDEX"; return ;;
    "debian:trixie-slim {{.Manifest.Digest}}") echo "sha256:$DEBIAN"; return ;;
    *) return 2 ;;
  esac
  echo '{"SLSA":{"buildDefinition":{"resolvedDependencies":[
    {"uri":"pkg:docker/node@24.1.0?platform=linux","digest":{"sha256":"${changed}"}},
    {"uri":"pkg:docker/'"$uri"'?platform=linux%2Famd64","digest":{"sha256":"'"$OLD"'"}}
  ]}}}'
}
`;
function run(env = {}, success = true) {
  expect(job?.if).toBe("github.event_name == 'schedule'");
  const result = spawnSync("bash", ["-c", commands + job.steps[0].run], {
    encoding: "utf8",
    env: {
      ERROR: "",
      ISSUES: "[]",
      HISTORY: "",
      NODE_INDEX: old,
      DEBIAN: old,
      OLD: old,
      GH_REPO: "example/waitron",
      ...env,
    },
  });
  expect(result.status === 0, result.stderr).toBe(success);
  return result.stdout.trim();
}

it("stays silent before release and when runtime indexes match despite a different build base", () => {
  expect(run({ ERROR: "release not found" })).toBe("");
  expect(run()).toBe("");
});

it("groups shared bases and comments only on changes missing from the issue and comments", () => {
  const first = run({ NODE_INDEX: changed });
  expect(first).toContain("issue create");
  expect(first).toMatch(/v1\.2\.3 node:24\.1\.0-slim a{64} → b{64}.*waitron, waitron-print-agent/);
  const env = {
    NODE_INDEX: changed,
    DEBIAN: changed,
    ISSUES: JSON.stringify([{ title: "Waitron release base images changed", number: 7 }]),
    HISTORY: first,
  };
  const second = run(env);
  expect(second).toContain("issue comment 7");
  expect(second).not.toContain("node:");
  expect(run({ ...env, HISTORY: first + "\n" + second })).toBe("");
});

it("fails before reporting partial results on lookup errors and missing digests", () => {
  for (const env of [{ ERROR: "timeout" }, { OLD: "" }, { NODE_INDEX: changed, DEBIAN: "" }])
    expect(run(env, false)).toBe("");
});
