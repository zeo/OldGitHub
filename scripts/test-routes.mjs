import assert from "node:assert/strict";
import test from "node:test";
import { isFullyCoveredUrl, resolveRoute } from "../src/router/resolve.ts";

const routedPages = [
  ["/", "", "top-level"],
  ["/search", "q=old+github", "top-level"],
  ["/topics/typescript", "", "top-level"],
  ["/collections/pixel-art-tools", "", "top-level"],
  ["/octocat", "", "profile"],
  ["/octocat/Hello-World", "", "repo-home"],
  ["/octocat/Hello-World/tree/main/src", "", "repo-tree"],
  ["/octocat/Hello-World/blob/main/README.md", "", "repo-blob"],
  ["/octocat/Hello-World/commits", "author=octocat", "repo-commits"],
  ["/octocat/Hello-World/commits/main", "", "repo-commits"],
  ["/octocat/Hello-World/commit/abc123", "", "repo-commit"],
  ["/octocat/Hello-World/compare/main...topic", "", "repo-compare"],
  ["/octocat/Hello-World/issues", "q=is%3Aopen", "repo-issues"],
  ["/octocat/Hello-World/pull/42/files", "", "repo-issue"],
  ["/octocat/Hello-World/wiki/Install", "", "repo-wiki"],
  ["/octocat/Hello-World/actions", "", "repo-actions"],
  ["/octocat/Hello-World/actions/runs/123", "", "repo-actions-run"],
  ["/octocat/Hello-World/graphs/contributors", "", "repo-graphs"],
  ["/octocat/Hello-World/security/advisories", "", "repo-security"],
  ["/octocat/Hello-World/discussions/7", "", "repo-discussion"],
  ["/octocat/Hello-World/settings/branches", "", "repo-settings"],
  ["/octocat/Hello-World/releases", "", "repo-other"],
  ["/orgs/google", "", "profile"],
  ["/orgs/google/repositories", "", "profile"],
  ["/orgs/google/people", "", "profile"],
  ["/orgs/google/projects", "", "profile"],
  ["/orgs/google/packages", "", "profile"],
  ["/orgs/google/sponsoring", "", "profile"],
  ["/marketplace", "type=actions", "top-level"],
];

test("routes supported pages to their renderer", () => {
  for (const [pathname, search, kind] of routedPages) {
    assert.equal(resolveRoute(pathname, search).kind, kind, pathname);
    assert.equal(isFullyCoveredUrl(pathname, search), true, pathname);
  }
});

test("keeps interactive and embedded pages native", () => {
  const nativePages = [
    "/new",
    "/login",
    "/codespaces",
    "/mobile",
    "/education",
    "/open-source/sponsors",
    "/marketplace/actions/checkout",
    "/orgs/google/settings",
    "/orgs/google/teams",
    "/orgs/google/billing",
    "/octocat/Hello-World/issues/new",
    "/octocat/Hello-World/issues/123abc",
    "/octocat/Hello-World/milestone/not-a-number",
    "/octocat/Hello-World/compare/main",
    "/octocat/Hello-World/releases/new",
    "/octocat/Hello-World/raw/main/README.md",
    "/octocat/Hello-World/fork",
    "/octocat/Hello-World/wiki/_edit",
    "/octocat/Hello-World/community/license/new",
    "/octocat/Hello-World/network/dependencies",
    "/octocat/Hello-World/projects/1",
    "/octocat/Hello-World/security/policy",
    "/octocat/Hello-World/security/dependabot",
    "/octocat/Hello-World/security/advisories/GHSA-1234",
  ];
  for (const pathname of nativePages) {
    assert.equal(resolveRoute(pathname, "").kind, "out-of-scope", pathname);
    assert.equal(isFullyCoveredUrl(pathname, ""), false, pathname);
  }
});

test("keeps expanded two-branch pull request forms native without changing normal diffs", () => {
  const path = "/octocat/Hello-World/compare/main...topic";
  const fork = "/octocat/Hello-World/compare/main...contributor:topic";
  for (const [pathname, search] of [[path, "expand=1"], [fork, "body=&expand=1&title=New+PR"]]) {
    assert.equal(resolveRoute(pathname, search).kind, "out-of-scope", pathname);
    assert.equal(isFullyCoveredUrl(pathname, search), false, pathname);
  }
  assert.equal(resolveRoute(path, "expand=0").kind, "repo-compare");
  assert.equal(isFullyCoveredUrl(path, "expand=0"), true);
});

test("preserves route details used by views", () => {
  assert.deepEqual(resolveRoute("/octocat/Hello-World/commits", "author=octocat"), {
    kind: "repo-commits",
    owner: "octocat",
    repo: "Hello-World",
    refAndPath: "",
    query: "author=octocat",
  });
  assert.equal(resolveRoute("/octocat", "tab=packages").tab, "packages");
  assert.equal(resolveRoute("/orgs/google/people", "").tab, "people");
  assert.equal(resolveRoute("/orgs/google/repositories", "").login, "google");
  assert.equal(resolveRoute("/octocat/Hello-World/pull/42/changes", "").tab, "files");
  assert.equal(resolveRoute("/octocat/Hello-World/actions/workflows/ci.yml", "page=2").workflowPath, "ci.yml");
  assert.deepEqual(resolveRoute("/octocat/Hello-World/milestone/3", "q=is%3Aopen"), {
    kind: "repo-issues",
    owner: "octocat",
    repo: "Hello-World",
    query: "q=is%3Aopen&milestone=3",
    subkind: "issues",
  });
  assert.equal(resolveRoute("/octocat/Hello-World/tree/feat/a/b", "").refAndPath, "feat/a/b");
});

test("decodes wiki page titles once", () => {
  assert.equal(resolveRoute("/octocat/Hello-World/wiki/Caf%C3%A9-notes", "").page, "Café-notes");
  assert.equal(resolveRoute("/octocat/Hello-World/wiki/Docs/Setup", "").page, "Docs/Setup");
  assert.equal(resolveRoute("/octocat/Hello-World/wiki/100%", "").page, "100%");
  assert.equal(resolveRoute("/octocat/Hello-World/wiki", "").page, "Home");
});
