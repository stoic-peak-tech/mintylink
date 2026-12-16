// Firefox build: same code as Chrome/Edge, different manifest.
// Firefox MV3 uses an event page (background.scripts) instead of a service worker,
// and needs a gecko id plus a data-collection declaration.
import { cp, rm, readFile, writeFile } from "node:fs/promises";
import { execSync } from "node:child_process";

execSync("node scripts/build.mjs", { stdio: "inherit" });
await rm("dist-firefox", { recursive: true, force: true });
await cp("dist", "dist-firefox", { recursive: true });

const manifest = JSON.parse(await readFile("dist-firefox/manifest.json", "utf8"));
manifest.background = { scripts: ["background.js"], type: "module" };
manifest.browser_specific_settings = {
  gecko: {
    id: "mintylink@stoicpeaktech.com",
    strict_min_version: "140.0",
    data_collection_permissions: { required: ["none"] },
  },
  gecko_android: { strict_min_version: "142.0" },
};
await writeFile("dist-firefox/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
console.log("Built to dist-firefox/. Load it at about:debugging (This Firefox > Load Temporary Add-on > manifest.json).");
