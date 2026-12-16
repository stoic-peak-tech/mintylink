import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });

await build({
  entryPoints: {
    background: "src/extension/background.ts",
    popup: "src/extension/popup.ts",
  },
  outdir: "dist",
  bundle: true,
  format: "esm",
  target: "chrome120",
  minify: false,
  logLevel: "info",
});

await cp("public", "dist", { recursive: true });
console.log("Built to dist/. Load it at chrome://extensions (Developer mode > Load unpacked).");
