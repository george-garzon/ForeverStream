// Builds the unpacked extension into dist/extension and zips it for the Chrome Web Store.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist", "extension");
rmSync(path.join(root, "dist"), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(root, "src"), out, { recursive: true });
cpSync(path.join(root, "manifest.json"), path.join(out, "manifest.json"));

// Sanity checks: every file the manifest points to exists.
const manifest = JSON.parse(readFileSync(path.join(out, "manifest.json"), "utf8"));
const refs = [
  manifest.action.default_popup,
  manifest.options_page,
  manifest.background.service_worker,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
];
const missing = refs.filter((f) => !existsSync(path.join(out, f)));
if (missing.length) {
  console.error("Missing files referenced by manifest.json:", missing.join(", "));
  process.exit(1);
}

const zip = path.join(root, "dist", `foreverstream-extension-${manifest.version}.zip`);
try {
  execFileSync("zip", ["-qr", zip, "."], { cwd: out, stdio: "inherit" });
  console.log(`Built ${path.relative(root, out)} and ${path.relative(root, zip)}`);
} catch {
  console.log(`Built ${path.relative(root, out)} (install the zip tool to also make a .zip)`);
}
