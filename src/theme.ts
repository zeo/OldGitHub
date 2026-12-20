export type Theme = "light" | "dark" | "auto";

const MEDIA = "(prefers-color-scheme: dark)";
const STORAGE_KEY = "theme";

let themeRevision = 0;
let mql: MediaQueryList | null = null;
let mqlListener: ((e: MediaQueryListEvent) => void) | null = null;

export async function applyTheme(): Promise<Theme> {
  const theme = await readStoredTheme();
  renderTheme(theme);
  return theme;
}

export function watchThemeChanges(): void {
  // React to storage changes from the options page or the in-page toggle.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    if (!changes[STORAGE_KEY]) return;
    const next = (changes[STORAGE_KEY].newValue as Theme | undefined) ?? "auto";
    updateWatchedTheme(next);
  });

  // Reconcile changes since the first paint, but don't apply an older read
  // over a preference already updated locally or through storage.onChanged.
  const revision = themeRevision;
  void readStoredTheme().then((theme) => {
    if (revision === themeRevision) updateWatchedTheme(theme);
  });
}

export async function setTheme(theme: Theme): Promise<void> {
  await chrome.storage.sync.set({ [STORAGE_KEY]: theme });
  updateWatchedTheme(theme);
}

export async function getCurrentTheme(): Promise<Theme> {
  return readStoredTheme();
}

async function readStoredTheme(): Promise<Theme> {
  try {
    const result = (await chrome.storage.sync.get(STORAGE_KEY)) as { theme?: Theme };
    const t = result.theme;
    if (t === "light" || t === "dark" || t === "auto") return t;
  } catch {
    // storage may be unavailable in some contexts
  }
  return "auto";
}

function renderTheme(theme: Theme): void {
  setEffectiveTheme(resolve(theme));
  cacheTheme(theme);
}

function updateWatchedTheme(theme: Theme): void {
  themeRevision++;
  renderTheme(theme);
  rewireMediaListener(theme);
}

function resolve(theme: Theme): "light" | "dark" {
  if (theme === "light") return "light";
  if (theme === "dark") return "dark";
  return matchMedia(MEDIA).matches ? "dark" : "light";
}

function setEffectiveTheme(effective: "light" | "dark"): void {
  document.documentElement.setAttribute("data-oldgh-theme", effective);
}

// eagerStyle reads this synchronously before chrome.storage resolves; "auto" is cached as-is so the next load follows the os
function cacheTheme(theme: Theme): void {
  try {
    localStorage.setItem("oldgh:theme-cache", theme);
  } catch {
    // localStorage may be unavailable (e.g. third-party context)
  }
}

function rewireMediaListener(theme: Theme): void {
  if (mql && mqlListener) {
    mql.removeEventListener("change", mqlListener);
    mqlListener = null;
  }
  if (theme !== "auto") return;
  mql = matchMedia(MEDIA);
  mqlListener = (e): void => {
    setEffectiveTheme(e.matches ? "dark" : "light");
  };
  mql.addEventListener("change", mqlListener);
}
