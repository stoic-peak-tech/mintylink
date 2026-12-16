// Builds the rule builder dev tool to tools/rule-builder/dist/. It is not part of the extension.
// Pass --watch to rebuild on changes, including edits to src/core/rules.json.
import { context } from "esbuild";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const src = resolve(root, "tools/rule-builder");
const out = resolve(src, "dist");
const rulesPath = resolve(root, "src/core/rules.json");
const watch = process.argv.includes("--watch");

/** `import rulesText from "virtual:rules-text"` gives the exact text of rules.json, formatting included. */
const rulesText = {
  name: "rules-text",
  setup(build) {
    build.onResolve({ filter: /^virtual:rules-text$/ }, () => ({ path: rulesPath, namespace: "rules-text" }));
    build.onLoad({ filter: /.*/, namespace: "rules-text" }, async () => ({
      contents: await readFile(rulesPath, "utf8"),
      loader: "text",
      watchFiles: [rulesPath],
    }));
  },
};

const copyStatic = {
  name: "copy-static",
  setup(build) {
    build.onEnd(async (result) => {
      if (result.errors.length) return;
      await copyFile(resolve(src, "index.html"), resolve(out, "index.html"));
      await copyFile(resolve(src, "rule-builder.css"), resolve(out, "rule-builder.css"));
      console.log(`Rule builder ready: open ${resolve(out, "index.html")}`);
    });
  },
};

await mkdir(out, { recursive: true });

const ctx = await context({
  entryPoints: { "rule-builder": resolve(src, "main.ts") },
  outdir: out,
  bundle: true,
  // IIFE rather than ESM so the page works when opened straight from disk (file://).
  format: "iife",
  target: "chrome120",
  logLevel: "warning",
  plugins: [rulesText, copyStatic],
});

if (watch) {
  await ctx.watch();
  console.log("Watching for changes…");
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
