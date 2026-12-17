/// <reference types="node" />
import { defineConfig, normalizePath, type Plugin } from "vite";
import { resolve } from "node:path";
import { buildManifest, type BrowserTarget } from "./src/manifest.config";

const contentEntry = resolve(import.meta.dirname, "src/content/index.ts");
const backgroundEntry = resolve(import.meta.dirname, "src/background/service-worker.ts");
const cssEntry = resolve(import.meta.dirname, "src/styles/2013.css");

function extensionManifest(mode: "development" | "production", target: BrowserTarget): Plugin {
  return {
    name: "oldgithub-manifest",
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).flatMap((output) => output.type === "chunk" ? [output] : []);
      const content = chunks.find((chunk) => chunk.facadeModuleId && normalizePath(chunk.facadeModuleId) === normalizePath(contentEntry));
      const background = chunks.find((chunk) => chunk.facadeModuleId && normalizePath(chunk.facadeModuleId) === normalizePath(backgroundEntry));
      if (!content || !background) throw new Error("extension entry chunk missing from build");

      // drop empty js wrapper emitted for the css-only entry
      for (const [key, output] of Object.entries(bundle)) {
        if (output.type === "chunk" && output.facadeModuleId && normalizePath(output.facadeModuleId) === normalizePath(cssEntry)) {
          delete bundle[key];
        }
      }

      this.emitFile({
        type: "asset",
        fileName: "src/content/index.js",
        source: `(async()=>{await import(${target === "firefox" ? "browser" : "chrome"}.runtime.getURL(${JSON.stringify(content.fileName)}))})();`,
      });
      this.emitFile({
        type: "asset",
        fileName: target === "firefox" ? "background.js" : "serviceWorker.js",
        source: `import ${JSON.stringify(`/${background.fileName}`)};`,
      });

      const manifest = buildManifest(mode, target);
      this.emitFile({
        type: "asset",
        fileName: "manifest.json",
        source: JSON.stringify(manifest, null, 2),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const target = mode === "firefox" ? "firefox" : "chromium";
  const isDev = mode === "development";
  return {
    resolve: {
      alias: {
        "@": resolve(import.meta.dirname, "src"),
      },
    },
    // Firefox exposes promise-based WebExtension APIs through the browser namespace.
    define: target === "firefox" ? { chrome: "browser" } : {},
    plugins: [extensionManifest(isDev ? "development" : "production", target)],
    build: {
      target: target === "firefox" ? "firefox140" : "chrome110",
      outDir: target === "firefox" ? "dist-firefox" : "dist",
      minify: !isDev,
      cssMinify: isDev ? false : "lightningcss",
      sourcemap: isDev,
      emptyOutDir: true,
      rolldownOptions: {
        input: {
          options: resolve(import.meta.dirname, "src/options/index.html"),
          content: contentEntry,
          background: backgroundEntry,
          "styles/2013": cssEntry,
        },
        output: {
          assetFileNames: (assetInfo) =>
            assetInfo.names?.includes("2013.css") || assetInfo.originalFileNames?.some((n) => n.endsWith("styles/2013.css"))
              ? "styles/2013.css"
              : "assets/[name]-[hash][extname]",
        },
      },
    },
  };
});
