import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { withDom } from "./dom-helper.mjs";
import { clearFirstLoad, clearPageCache, keepFirstLoad } from "../src/adapters/_page.ts";
import { dispatchRoute } from "../src/router/dispatch.ts";

test("repo home renders the classic chrome and README without embedded data (#2)", async (t) => {
  const slug = "octocat/fallback-fixture";
  const repoUrl = "https://github.com/" + slug;
  const apiUrl = "https://api.github.com/repos/" + slug;
  const branch = "trunk";
  const readmeTitle = "Recovered README";
  t.after(withDom("<!doctype html><main>Native repository without embedded data</main>", repoUrl));
  t.after(clearFirstLoad);
  t.after(clearPageCache);
  keepFirstLoad();

  const responses = new Map([
    [repoUrl, { payload: { codeViewRepoRoute: {
      refInfo: { name: branch },
      tree: { items: [{ name: "README.md", path: "README.md", contentType: "file" }] },
      overview: {
        overviewFiles: [{
          preferredFileType: "readme",
          path: "README.md",
          richText: '<article class="markdown-body"><h1>' + readmeTitle + "</h1></article>",
        }],
        sidebarAboutData: { sections: { releases: { releaseCount: 0, tagCount: 0 } } },
      },
    } } }],
    [apiUrl, { full_name: slug, default_branch: branch }],
    [repoUrl + "/tree-commit-info/" + branch, { entries: {} }],
    [repoUrl + "/_sidebar", { contributors: { contributorCount: 0 } }],
    [repoUrl + "/branch-and-tag-count", { branches: 1, tags: 0 }],
    [repoUrl + "/latest-commit/" + branch, { oid: "abc123def" }],
  ]);
  const fallbackRequests = [];
  const unexpected = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = String(input);
    if (!responses.has(url)) {
      unexpected.push(url);
      return new Response(null, { status: 404 });
    }
    if (url === repoUrl) fallbackRequests.push([init?.headers?.Accept, init?.credentials]);
    return Response.json(responses.get(url));
  });

  await dispatchRoute(location);
  await setImmediate(); // Let fire-and-forget sidebar and tree hydration settle.

  assert.deepEqual(fallbackRequests, [["application/json", "include"]]);
  assert.deepEqual(unexpected, []);
  assert.equal(document.querySelector(".oldgh-body-error"), null);
  const title = document.querySelector(".oldgh-repo-header__title strong");
  assert.equal(title?.textContent, "fallback-fixture");
  assert.equal(document.querySelector(".oldgh-repo-tabs__link[aria-current=page]")?.textContent.trim(), "Code");
  const readmeLink = "/" + slug + "/blob/" + branch + "/README.md";
  assert.equal(document.querySelector('table[aria-label="Files"] a')?.getAttribute("href"), readmeLink);
  assert.equal(document.querySelector(".oldgh-repo-home__readme-body article h1")?.textContent, readmeTitle);
});
