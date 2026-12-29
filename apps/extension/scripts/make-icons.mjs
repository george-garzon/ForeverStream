// Renders the ForeverStream mark to the extension's PNG icons (Chrome needs PNG) and the website's favicon.ico. Run from the repo root: node apps/extension/scripts/make-icons.mjs
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
for (const size of [16, 32, 48, 128]) {
  await sharp(at("../../web/public/icon.svg"), { density: 72 }).resize(size, size).png().toFile(at(`../src/icons/icon-${size}.png`));
}

// An .ico is a 22-byte header followed by the PNG itself.
const png = await sharp(at("../../web/public/icon.svg"), { density: 72 }).resize(32, 32).png().toBuffer();
const header = Buffer.alloc(22);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(1, 4); // image count
header.writeUInt8(32, 6); // width
header.writeUInt8(32, 7); // height
header.writeUInt16LE(1, 10); // colour planes
header.writeUInt16LE(32, 12); // bits per pixel
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(header.length, 18);
await writeFile(at("../../web/public/favicon.ico"), Buffer.concat([header, png]));
console.log("icons written to apps/extension/src/icons and apps/web/public/favicon.ico");
