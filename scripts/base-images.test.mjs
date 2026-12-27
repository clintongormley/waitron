import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

const workflow = parse(readFileSync(".github/workflows/image-apt-cache.yml", "utf8"));
const job = workflow.jobs["base-images"];
const title = "Waitron release base images changed";
const old = "a".repeat(64);
const changed = "b".repeat(64);
const commands = `
GH_REPO=example/waitron
: "\${ERROR=}" "\${HISTORY=}" "\${ISSUES=[]}" "\${DEBIAN=${old}}" "\${NODE_INDEX=${old}}" "\${OLD=${old}}"
gh() {
  case "$1 $2" in
    "release view") if [[ -n $ERROR ]]; then echo "$ERROR" >&2; return 1; fi; echo v1.2.3 ;;
    "api --paginate") [[ $3 == "repos/$GH_REPO/issues?state=open&creator=github-actions%5Bbot%5D" ]] && echo "$ISSUES" ;;
    "issue view") [[ "$*" == "issue view 7 --json body,comments --jq .body, .comments[].body" && $HISTORY != fail ]] && echo "$HISTORY" ;;
    "issue create"|"issue comment") echo "$*" ;;
    *) return 2 ;;
  esac
}
docker() {
  case "$4 $6" in
    */waitron-tunnel:1.2.3*Provenance*) local uri=debian@trixie-slim ;;
    */waitron:1.2.3*Provenance*|*/waitron-print-agent:1.2.3*Provenance*) local uri=node@24.1.0-slim ;;
    "node:24.1.0-slim {{.Manifest.Digest}}") echo "sha256:$NODE_INDEX"; return ;;
    "debian:trixie-slim {{.Manifest.Digest}}") [[ $DEBIAN != fail ]] && echo "sha256:$DEBIAN"; return ;;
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
  expect(job.permissions).toEqual({ contents: "read", issues: "write" });
  expect(job.steps[0].env.GH_REPO).toBe("${{ github.repository }}");
  expect(job.steps[0].env.GH_TOKEN).toBe("${{ github.token }}");
  const result = spawnSync("bash", ["-c", commands + job.steps[0].run], {
    encoding: "utf8",
    env,
  });
  expect(result.status === 0, result.stderr).toBe(success);
  if (env.DEBIAN === "fail") expect(result.stderr).toContain("not checked");
  return result.stdout.trim();
}

it("stays silent before release and when runtime indexes match despite a different build base", () => {
  expect(run({ ERROR: "release not found" })).toBe("");
  expect(run()).toBe("");
});

it("groups shared bases and comments only on changes missing from the issue and comments", () => {
  const first = run({ NODE_INDEX: changed });
  expect(first).toContain("issue create --title " + title);
  expect(first).toMatch(/v1\.2\.3 node:24\.1\.0-slim a{64} → b{64}.*waitron, waitron-print-agent/);
  const issues = [
    { title: "Other", number: 1 },
    { title, number: 2, pull_request: {} },
    { title, number: 7 },
  ];
  const ISSUES = JSON.stringify(issues);
  const env = { NODE_INDEX: changed, DEBIAN: changed, ISSUES, HISTORY: first };
  expect(run({ ...env, HISTORY: "fail" }, false)).toBe("");
  const second = run(env);
  expect(second).toMatch(
    /issue comment 7 .*app and print agent.*[\s\S]*debian:trixie-slim .*waitron-tunnel/,
  );
  expect(second).not.toContain("node:");
  expect(run({ ...env, HISTORY: first + "\n" + second })).toBe("");
});

it("fails before reporting partial results on lookup errors and missing digests", () => {
  for (const env of [{ ERROR: "timeout" }, { OLD: "" }, { DEBIAN: "fail" }, { DEBIAN: "" }])
    expect(run({ NODE_INDEX: changed, ...env }, false)).toBe("");
});
