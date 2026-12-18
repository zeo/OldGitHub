import assert from "node:assert/strict";
import test from "node:test";
import { matchPath, preparePaths, rankPaths, rankPreparedPaths } from "../src/util/fuzzy.ts";

test("matchPath keeps hits in the file name when it can", () => {
  const m = matchPath("index", "src/views/index.ts");
  assert.deepEqual(m.hits, [10, 11, 12, 13, 14]);
  assert.equal(m.gaps, 0);
  assert.equal(m.inName, true);
  assert.equal(matchPath("xyz", "src/views/index.ts"), null);
  assert.ok(matchPath("SVI", "src/views/index.ts"));
});

test("rankPaths puts file name matches first, then tighter, then shorter", () => {
  const paths = ["docs/router/notes.md", "src/router/index.ts", "src/router.ts", "scripts/test-router.mjs"];
  assert.deepEqual(rankPaths("router", paths, 10).map((m) => m.path), ["src/router.ts", "scripts/test-router.mjs", "src/router/index.ts", "docs/router/notes.md"]);
  assert.equal(rankPaths("", paths, 2).length, 2);
});

test("rankPaths prefers a contiguous file name match over a stray extension letter", () => {
  const paths = ["src/a/simpleFindWidget.css", "src/b/findWidget.ts", "src/b/findWidget.css", "src/find/widget.ts"];
  assert.deepEqual(rankPaths("findwidget", paths, 10).map((m) => m.path), ["src/b/findWidget.ts", "src/b/findWidget.css", "src/a/simpleFindWidget.css", "src/find/widget.ts"]);
});

test("reverse subsequence search consumes each position only once", () => {
  assert.equal(matchPath("aa", "a"), null);
  assert.equal(matchPath("aba", "ba"), null);
  assert.deepEqual(matchPath("abc", "a/b/c")?.hits, [0, 2, 4]);
});

test("prepared finder rows equal a stable full sort across batch boundaries", () => {
  const paths = Array.from({ length: 270 }, (_, i) =>
    [`src/part${String(i).padStart(3, "0")}/file.ts`, `lib/file-${i}.ts`, "docs/FiLe", "a/😀", "İ/ReadMe"][i % 5]);
  paths.push("file", "file.ts", "f/i/l/e", "FILE");
  const entries = preparePaths(paths);
  for (const q of ["", "file", "F", "ts", "fi.ts", "İ", "😀", "missing"]) {
    for (const limit of [0, 1, 2, 17, 50, 137, paths.length, Infinity, -1, 1.5]) {
      assert.deepEqual(rankPreparedPaths(q, entries, limit), rankPaths(q, paths, limit));
    }
  }
});
