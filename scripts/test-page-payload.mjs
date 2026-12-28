import assert from "node:assert/strict";
import test from "node:test";
import { withDom } from "./dom-helper.mjs";
import { clearPageCache, loadPagePayload } from "../src/adapters/_page.ts";
import { getCommit } from "../src/adapters/repo-commit.ts";
import { getRepoCommits } from "../src/adapters/repo-commits.ts";
import { getFileList } from "../src/adapters/repo-files.ts";
import { getIssueList } from "../src/adapters/repo-issues.ts";
import { getRepoTree } from "../src/adapters/repo-overview.ts";

const repoUrl = "https://github.com/octocat/app";
const oid = "a".repeat(40);
const refInfo = { name: "trunk", currentOid: oid };
const commit = { oid, url: `/octocat/app/commit/${oid}`, authoredDate: "2026-12-01T00:00:00Z", committedDate: "2026-12-01T00:00:00Z", shortMessage: "Add a file" };

// every page answers html without the embedded script, and json only when asked for it
function servePages(t, payloads) {
  const requests = [];
  t.after(withDom());
  t.after(clearPageCache);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const accept = init?.headers?.Accept;
    requests.push([accept, url.slice(repoUrl.length)]);
    if (url.endsWith(".diff")) return new Response("");
    if (url === `${repoUrl}/tree-list/${oid}`) return Response.json({ paths: ["src/a.ts"] });
    if (accept !== "application/json") return new Response("<!doctype html><main>No embedded data</main>");
    assert.equal(init.credentials, "include");
    const payload = payloads[url.slice(repoUrl.length)];
    return payload ? Response.json({ payload }) : new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
  });
  return requests;
}

test("a directory and the file finder read the page json when the embedded data is missing (#3)", async (t) => {
  const requests = servePages(t, { "/tree/trunk/src": { codeViewTreeRoute: {
    refInfo, path: "src", tree: { items: [{ name: "a.ts", path: "src/a.ts", contentType: "file" }] },
  } } });
  const tree = await getRepoTree("octocat", "app", "trunk/src");
  assert.equal(tree.branch, "trunk");
  assert.deepEqual(tree.items, [{ name: "a.ts", path: "src/a.ts", isDirectory: false }]);
  assert.deepEqual(requests, [["text/html", "/tree/trunk/src"], ["application/json", "/tree/trunk/src"]]);
  assert.deepEqual(await getFileList("octocat", "app", "/octocat/app/tree/trunk/src"), { ref: "trunk", paths: ["src/a.ts"] });
});

test("commit history and a commit read the page json when the embedded data is missing (#3)", async (t) => {
  servePages(t, {
    "/commits/trunk?after=x": { commitsRefRoute: { refInfo, commitGroups: [{ title: "Dec 1, 2026", commits: [commit] }] } },
    [`/commit/${oid}`]: { commitRoute: { commit } },
  });
  const history = await getRepoCommits("octocat", "app", "trunk", "after=x");
  assert.equal(history.branch, "trunk");
  assert.equal(history.groups[0]?.commits[0]?.oid, oid);
  assert.equal((await getCommit("octocat", "app", oid)).shortMessage, "Add a file");
});

test("the issue list reads the page json when the embedded data is missing (#3)", async (t) => {
  const requests = servePages(t, {});
  await assert.rejects(getIssueList("octocat", "app", "", "issues"), /embeddedData script not found/);
  const jsonPath = requests.find(([accept]) => accept === "application/json")[1];
  t.mock.restoreAll();
  clearPageCache();
  servePages(t, { [jsonPath]: { issuesIndexContentRoute: { results: [], pageInfo: { totalCount: 7 } } } });
  assert.equal((await getIssueList("octocat", "app", "", "issues")).openCount, 7);
});

test("a page with neither embedded data nor json keeps the clear failure", async (t) => {
  servePages(t, {});
  await assert.rejects(loadPagePayload(`${repoUrl}/labels`), /embeddedData script not found/);
});
