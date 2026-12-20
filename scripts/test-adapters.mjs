import assert from "node:assert/strict";
import test from "node:test";
import { withDom } from "./dom-helper.mjs";
import { clearFirstLoad, clearPageCache, extractEmbeddedPayload, fetchPageDoc, keepFirstLoad } from "../src/adapters/_page.ts";
import { getRepoOverview } from "../src/adapters/repo-overview.ts";
import { forgetRepoSummary, getRepoSummary } from "../src/adapters/repo.ts";
import { getFileList } from "../src/adapters/repo-files.ts";
import { getIssueList } from "../src/adapters/repo-issues.ts";
import { mountRepoBlob } from "../src/views/repo-blob.ts";

test("fetchPageDoc enforces origin, shares network fetches, and isolates DOM mutations", async (t) => {
  t.after(withDom());
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; clearPageCache(); clearFirstLoad(); });

  clearFirstLoad();
  clearPageCache();
  await assert.rejects(fetchPageDoc("https://evil.example/x"), /cross-origin/);

  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(`<html><body><main><p id="keep">hi</p><header class="AppHeader">chrome</header></main></body></html>`);
  };

  const doc1 = await fetchPageDoc("/octocat/hello");
  doc1.querySelector("header.AppHeader")?.remove();
  const doc2 = await fetchPageDoc("https://github.com/octocat/hello");

  assert.equal(calls, 1);
  assert.ok(doc2.querySelector("header.AppHeader"));
  assert.equal(doc2.querySelector("#keep")?.textContent, "hi");
});

test("blob navigation keeps case-sensitive refs and file names separate in the page cache", async (t) => {
  t.after(withDom());
  t.after(clearPageCache);
  const fetchPage = t.mock.method(globalThis, "fetch", async (url) => {
    const [, , , , ref, path] = new URL(url).pathname.split("/");
    const embedded = JSON.stringify({
      payload: {
        codeViewBlobLayoutRoute: { refInfo: { name: ref }, path, blob: {} },
        "codeViewBlobLayoutRoute.StyledBlob": { rawLines: [`${ref}/${path}`] },
      },
    });
    return new Response(`<script type="application/json" data-target="react-app.embeddedData">${embedded}</script>`);
  });

  for (const refAndPath of ["Main/README.txt", "main/README.txt", "main/readme.txt", "Main/README.txt"]) {
    await mountRepoBlob("Octocat", "App", refAndPath);
    assert.equal(document.querySelector(".oldgh-repo-blob__code")?.textContent, refAndPath);
  }
  assert.equal(fetchPage.mock.callCount(), 3);
});

test("extractEmbeddedPayload throws clear failure when missing or malformed", (t) => {
  t.after(withDom());
  const emptyDoc = new DOMParser().parseFromString("<html><body></body></html>", "text/html");
  assert.throws(() => extractEmbeddedPayload(emptyDoc), /not found/);

  const badDoc = new DOMParser().parseFromString(
    `<script type="application/json" data-target="react-app.embeddedData">{bad</script>`,
    "text/html",
  );
  assert.throws(() => extractEmbeddedPayload(badDoc), /invalid JSON/);
});

test("repo home recovers the branch and files when the first load lacks embedded data", async (t) => {
  t.after(withDom("<main></main>", "https://github.com/octocat/app"));
  t.after(clearPageCache);
  t.after(clearFirstLoad);
  keepFirstLoad();
  const request = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://github.com/octocat/app");
    assert.equal(init.headers.Accept, "application/json");
    assert.equal(init.credentials, "include");
    return Response.json({ payload: { codeViewRepoRoute: {
      refInfo: { name: "trunk" },
      tree: { items: [{ name: "src", path: "src", contentType: "directory" }] },
    } } });
  });

  const overview = await getRepoOverview("octocat", "app");
  assert.equal(overview.branch, "trunk");
  assert.deepEqual(overview.tree, [{ name: "src", path: "src", isDirectory: true }]);
  assert.equal(request.mock.callCount(), 1);
});

test("getRepoSummary detects hasSettings and forgetRepoSummary clears cache", async (t) => {
  t.after(withDom());
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; clearPageCache(); forgetRepoSummary("octocat", "app"); });

  clearPageCache();
  forgetRepoSummary("octocat", "app");
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches++;
    const settingsLink = fetches === 1 ? `<a href="/octocat/app/settings">Settings</a>` : "";
    const stars = fetches === 1 ? 10 : 11;
    const embedded = JSON.stringify({
      payload: { codeViewRepoRoute: { overview: { sidebarAboutData: { stargazerCount: stars, forksCount: 2, watcherCount: 1 } } } },
    });
    return new Response(`<html><body>${settingsLink}<script type="application/json" data-target="react-app.embeddedData">${embedded}</script></body></html>`);
  };

  const first = await getRepoSummary("octocat", "app");
  assert.equal(first.hasSettings, true);
  assert.equal(first.stars, 10);

  const cached = await getRepoSummary("octocat", "app");
  assert.equal(cached.stars, 10);
  assert.equal(fetches, 1);

  forgetRepoSummary("octocat", "app");
  clearPageCache();
  const refreshed = await getRepoSummary("octocat", "app");
  assert.equal(refreshed.hasSettings, false);
  assert.equal(refreshed.stars, 11);
});

test("getFileList reads refInfo from embeddedData", async (t) => {
  t.after(withDom());
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; });

  const embedded = JSON.stringify({ payload: { codeViewRepoRoute: { refInfo: { name: "feat/x", currentOid: "abc123def" } } } });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/tree-list/")) {
      return new Response(JSON.stringify({ paths: ["README.md", "src/a.ts"] }), { status: 200 });
    }
    return new Response(`<html><body><script type="application/json" data-target="react-app.embeddedData">${embedded}</script></body></html>`);
  };

  const result = await getFileList("octocat", "embed-test", "/octocat/embed-test/tree/feat/x");
  assert.equal(result.ref, "feat/x");
  assert.deepEqual(result.paths, ["README.md", "src/a.ts"]);
});

test("getIssueList loads open and closed issue counts in parallel and honors ?state=closed", async (t) => {
  t.after(withDom());
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; clearPageCache(); });

  clearPageCache();
  const requested = [];
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    const isClosedReq = String(url).includes("is%3Aclosed");
    const embedded = JSON.stringify({
      payload: {
        issuesIndexContentRoute: {
          pageInfo: { totalCount: isClosedReq ? 7 : 3, currentPage: 1, totalPages: 1 },
          results: [{ issue: { number: isClosedReq ? 99 : 1, title: "Bug", state: isClosedReq ? "CLOSED" : "OPEN", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", commentCount: 0, labels: [] } }],
        },
      },
    });
    return new Response(`<html><body><script type="application/json" data-target="react-app.embeddedData">${embedded}</script></body></html>`);
  };

  const list = await getIssueList("octocat", "Hello-World", "state=closed", "issues");
  assert.equal(requested.length, 2);
  assert.equal(list.closedCount, 7);
  assert.equal(list.openCount, 3);
  assert.equal(list.rows[0]?.number, 99);
});
