// Paints the hero's clouds: original artwork, generated. Run from apps/web: node scripts/make-clouds.mjs
// Each cloud is a pile of soft spheres with noisy edges, lit from the upper right like the sun in the hero.
import sharp from "sharp";

const clouds = {
  // name: [width, height, seed, edge softness, sideways stretch, puffs as [x, y, radius] in heights of the picture]
  "cumulus-a": [1120, 500, 3, 0.12, 1.15, [[1.18, 0.5, 0.34], [0.84, 0.6, 0.26], [1.55, 0.58, 0.29], [0.55, 0.7, 0.19], [1.86, 0.7, 0.18], [1.02, 0.34, 0.2], [1.34, 0.3, 0.18], [1.62, 0.42, 0.15], [0.72, 0.5, 0.15], [0.34, 0.77, 0.11], [1.2, 0.72, 0.24], [1.98, 0.77, 0.1]]],
  "cumulus-b": [860, 430, 11, 0.12, 1.15, [[0.92, 0.52, 0.32], [0.6, 0.65, 0.23], [1.3, 0.64, 0.25], [0.78, 0.35, 0.18], [1.08, 0.32, 0.16], [0.36, 0.75, 0.13], [1.58, 0.74, 0.14], [1.36, 0.48, 0.14], [0.95, 0.74, 0.22]]],
  bank: [1120, 330, 23, 0.24, 1.9, [[1.5, 0.56, 0.3], [0.95, 0.64, 0.23], [2.1, 0.6, 0.27], [1.2, 0.42, 0.2], [1.8, 0.4, 0.2], [0.58, 0.72, 0.15], [2.6, 0.7, 0.18], [1.6, 0.74, 0.2], [2.3, 0.45, 0.14]]],
  wisp: [860, 220, 41, 0.42, 3, [[1.7, 0.56, 0.24], [1.05, 0.62, 0.17], [2.45, 0.6, 0.18], [1.4, 0.44, 0.15], [2.1, 0.42, 0.15], [2.95, 0.66, 0.1], [0.7, 0.68, 0.1]]],
};

const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function noise(seed) {
  const at = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return n - Math.floor(n); };
  const one = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
    return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
  };
  return (x, y) => (one(x, y) * 0.53 + one(x * 2.1, y * 2.1) * 0.27 + one(x * 4.3, y * 4.3) * 0.13 + one(x * 8.7, y * 8.7) * 0.07) * 2 - 1;
}

const LIGHT = [0.46, -0.74, 0.49];
const SHADE = [183, 200, 225], BODY = [226, 234, 245], LIT = [255, 252, 247];

for (const [name, [W, H, seed, soft, stretch, puffs]] of Object.entries(clouds)) {
  const n = noise(seed), m = noise(seed + 50), px = Buffer.alloc(W * H * 4);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const X = i / H, Y = j / H;
      const x = X + n(X * 4, Y * 4) * 0.07 + n(X * 13, Y * 13) * 0.03;
      const y = Y + m(X * 4, Y * 4) * 0.06 + m(X * 13, Y * 13) * 0.03;
      let total = 0, light = 0, cover = 0;
      for (const [cx, cy, r] of puffs) {
        // Below its middle a puff is squashed, which gives the cloud a flat base.
        const dx = (x - cx) / (r * stretch), dy = ((y - cy) / r) * (y > cy ? 1.35 : 1), d = Math.hypot(dx, dy);
        cover = Math.max(cover, 1 - smooth(1 - soft * 2.2, 1 + soft, d));
        if (d >= 1.2) continue;
        const z = Math.sqrt(Math.max(0, 1 - d * d)), w = Math.exp(11 * (z * r + cy * 0.25)) * (1.2 - d);
        total += w;
        light += w * (dx * LIGHT[0] + dy * LIGHT[1] + z * LIGHT[2]);
      }
      const lit = total ? light / total : 0;
      const t = smooth(-0.75, 0.95, lit + (0.5 - Y) * 0.55 + n(X * 7 + 7, Y * 7) * 0.2);
      const [a, b, k] = t < 0.5 ? [SHADE, BODY, t * 2] : [BODY, LIT, t * 2 - 1];
      const edge = smooth(0, 0.05, X) * smooth(0, 0.05, W / H - X) * smooth(0, 0.05, Y) * smooth(0, 0.1, 1 - Y);
      const o = (j * W + i) * 4;
      for (let c = 0; c < 3; c++) px[o + c] = mix(a[c], b[c], k);
      px[o + 3] = 255 * cover * edge * mix(1, 0.62, smooth(0.6, 0.95, Y));
    }
  const info = await sharp(px, { raw: { width: W, height: H, channels: 4 } }).blur(2).webp({ quality: 78, alphaQuality: 80 }).toFile(`public/clouds/${name}.webp`);
  console.log(name, `${W}x${H}`, `${Math.round(info.size / 1024)} KB`);
}
