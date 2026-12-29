// Cleans the footer mascot's cut-out edge and writes public/mascot.webp.
// Usage: node scripts/make-mascot.mjs <source.png>
import sharp from "sharp";

const { data, info } = await sharp(process.argv[2]).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

// The source is nearly opaque (alpha 250) inside, with a faint halo outside: stretch 60..235 to 0..255.
for (let i = 3; i < data.length; i += 4) data[i] = Math.max(0, Math.min(255, Math.round(((data[i] - 60) / 175) * 255)));

const figure = await sharp(data, { raw: info }).png().toBuffer();
const out = await sharp(figure).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).resize({ width: 960 }).webp({ quality: 80, alphaQuality: 100 }).toFile("public/mascot.webp");
console.log(`public/mascot.webp ${out.width}x${out.height} ${Math.round(out.size / 1024)} KB`);
