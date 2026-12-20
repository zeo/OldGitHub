import assert from "node:assert/strict";
import test from "node:test";
import { withDom } from "./dom-helper.mjs";
import { getCompare } from "../src/adapters/repo-compare.ts";
import { clearApiCache } from "../src/adapters/rate-limit.ts";
import { mountRepoCompare } from "../src/views/repo-compare.ts";

test("compare decodes a slash ref before constructing web and API request URLs", async (t) => {
  t.after(clearApiCache);
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(url);
    return urls.length === 1 ? new Response(null, { status: 404 }) : Response.json({ files: [] });
  });

  const view = await getCompare("octocat", "app", "main...feature%2Fname");
  assert.deepEqual(urls, [
    "https://github.com/octocat/app/compare/main...feature/name.diff",
    "https://api.github.com/repos/octocat/app/compare/main...feature%2Fname",
  ]);
  assert.equal(view.base, "main");
  assert.equal(view.head, "feature/name");
  assert.equal(view.threeDot, true);
});

test("compare uses the real two-dot separator and displays literal percent escapes only once decoded", async (t) => {
  t.after(withDom());
  const request = t.mock.method(globalThis, "fetch", async () => new Response(""));
  await mountRepoCompare("octocat", "app", "release%2Etrain..feature%252Fname");

  const refs = Array.from(document.querySelectorAll(".oldgh-repo-compare__refs a"), (link) => [
    link.textContent,
    link.getAttribute("href"),
  ]);
  assert.deepEqual(refs, [
    ["release.train", "/octocat/app/tree/release.train"],
    ["feature%2Fname", "/octocat/app/tree/feature%252Fname"],
  ]);
  assert.equal(document.querySelector(".oldgh-repo-compare__sep")?.textContent, "..");
  assert.equal(request.mock.calls[0]?.arguments[0], "https://github.com/octocat/app/compare/release.train..feature%252Fname.diff");
});

test("encoded dots are not a compare separator", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response(""));
  await assert.rejects(getCompare("octocat", "app", "main%2E%2E%2Etopic"), /unrecognized compare range/);
  assert.equal(request.mock.callCount(), 0);
});

test("a malformed percent escape is kept literal and does not prevent an ordinary comparison", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response(""));
  const view = await getCompare("octocat", "app", "main...topic%");

  assert.equal(view.head, "topic%");
  assert.equal(request.mock.calls[0]?.arguments[0], "https://github.com/octocat/app/compare/main...topic%25.diff");
});

test("an unavailable two-dot diff is not replaced with a three-dot comparison", async (t) => {
  t.after(clearApiCache);
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(url);
    if (urls.length === 1) return new Response(null, { status: 503 });
    return Response.json({ files: [{ filename: "merge-base-only.txt", status: "added" }] });
  });

  await assert.rejects(getCompare("octocat", "app", "main..topic"), {
    name: "getCompare",
    message: /two-dot diff/,
  });
  assert.deepEqual(urls, ["https://github.com/octocat/app/compare/main..topic.diff"]);
});

test("successful HTML is not mistaken for an empty comparison", async (t) => {
  t.after(clearApiCache);
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(url);
    if (urls.length === 1) {
      return new Response("<!doctype html><title>Sign in</title>", {
        headers: { "content-type": "Text/HTML; Charset=UTF-8" },
      });
    }
    return Response.json({ files: [{ filename: "changed.txt", status: "added" }] });
  });

  const view = await getCompare("octocat", "app", "main...topic");
  assert.deepEqual(view.files.map((file) => file.path), ["changed.txt"]);
  assert.deepEqual(urls, [
    "https://github.com/octocat/app/compare/main...topic.diff",
    "https://api.github.com/repos/octocat/app/compare/main...topic",
  ]);
});

test("successful XHTML cannot replace a requested two-dot diff", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response("<html />", {
    headers: { "content-type": "application/xhtml+xml" },
  }));
  await assert.rejects(getCompare("octocat", "app", "main..topic"), /two-dot diff/);
  assert.equal(request.mock.callCount(), 1);
});

test("a genuine empty diff remains a valid identical comparison", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response("", {
    headers: { "content-type": "text/plain; charset=utf-8" },
  }));
  const view = await getCompare("octocat", "app", "main..topic");

  assert.deepEqual(view.files, []);
  assert.equal(view.threeDot, false);
  assert.equal(request.mock.callCount(), 1);
});

test("fork compare labels do not invent tree links in the base repository", async (t) => {
  t.after(withDom());
  const request = t.mock.method(globalThis, "fetch", async () => new Response(""));
  await mountRepoCompare("upstream", "app", "main...contributor:topic%2Fname");

  const refs = document.querySelectorAll(".oldgh-repo-compare__refs .oldgh-breadcrumb__ref");
  assert.equal(refs[0]?.querySelector("a")?.getAttribute("href"), "/upstream/app/tree/main");
  assert.equal(refs[1]?.querySelector("strong")?.textContent, "contributor:topic/name");
  assert.equal(refs[1]?.querySelector("a")?.getAttribute("href") ?? null, null);
  assert.equal(request.mock.calls[0]?.arguments[0], "https://github.com/upstream/app/compare/main...contributor:topic/name.diff");

  await mountRepoCompare("upstream", "app", "upstream:main...contributor:topic%2Fname");
  assert.equal(document.querySelectorAll(".oldgh-repo-compare__refs a").length, 0);
  assert.deepEqual(
    Array.from(document.querySelectorAll(".oldgh-repo-compare__refs strong"), (ref) => ref.textContent),
    ["upstream:main", "contributor:topic/name"],
  );
});
