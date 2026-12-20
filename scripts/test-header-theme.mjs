import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { withDom } from "./dom-helper.mjs";
import { mountHeader } from "../src/views/header.ts";

function headerFixture(t, initialTheme) {
  t.after(withDom('<!doctype html><meta name="user-login" content="octocat"><main></main>'));
  // Exercise header behavior without starting a long notification polling timer.
  Object.defineProperty(document, "hidden", { value: true });
  const prevChrome = globalThis.chrome;
  t.after(() => {
    if (prevChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = prevChrome;
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://github.com/notifications/beacon/count");
    return Response.json({ count: 0 });
  });

  let theme = initialTheme;
  let nextRead;
  const writes = [];
  const listeners = new Set();
  const externalUpdate = (next) => {
    const old = theme;
    theme = next;
    for (const listener of listeners) listener({ theme: { oldValue: old, newValue: next } }, "sync");
  };
  globalThis.chrome = {
    storage: {
      sync: {
        get: async () => {
          const pending = nextRead;
          nextRead = undefined;
          return pending ?? { theme };
        },
        set: async ({ theme: next }) => {
          writes.push(next);
          externalUpdate(next);
        },
      },
      onChanged: {
        addListener: (listener) => listeners.add(listener),
        removeListener: (listener) => listeners.delete(listener),
      },
    },
  };
  return { externalUpdate, writes, deferNextRead: (promise) => { nextRead = promise; } };
}

function getMenu() {
  const menu = document.querySelector("[data-oldgh-theme-menu]");
  assert.ok(menu);
  return menu;
}

function checkedThemes(menu) {
  return Array.from(menu.querySelectorAll('[role="menuitemradio"][aria-checked="true"]'), (button) => button.dataset.theme);
}

test("theme radio selection updates after an Options or other-tab change without remounting", async (t) => {
  const fixture = headerFixture(t, "dark");
  await mountHeader();
  await setImmediate();
  const menu = getMenu();
  assert.deepEqual(checkedThemes(menu), ["dark"]);

  fixture.externalUpdate("light");
  await setImmediate();
  assert.equal(getMenu(), menu);
  assert.deepEqual(checkedThemes(menu), ["light"]);
  assert.deepEqual(fixture.writes, []);
});

test("clicking a theme saves it, updates the radio selection, and closes the menu", async (t) => {
  const fixture = headerFixture(t, "light");
  await mountHeader();
  await setImmediate();
  const menu = getMenu();
  menu.open = true;

  const dark = menu.querySelector('button[data-theme="dark"]');
  assert.ok(dark);
  dark.click();
  await setImmediate();

  assert.deepEqual(fixture.writes, ["dark"]);
  assert.deepEqual(checkedThemes(menu), ["dark"]);
  assert.equal(menu.open, false);
});

test("a late mount-time theme read cannot overwrite a newer menu selection", async (t) => {
  const fixture = headerFixture(t, "dark");
  const pending = Promise.withResolvers();
  fixture.deferNextRead(pending.promise);
  await mountHeader();

  fixture.externalUpdate("auto");
  await setImmediate();
  pending.resolve({ theme: "dark" });
  await setImmediate();
  assert.deepEqual(checkedThemes(getMenu()), ["auto"]);
});
