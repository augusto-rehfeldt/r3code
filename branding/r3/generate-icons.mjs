// Regenerates the R3 icons in branding/r3/ from the T3 originals in the working tree: each icon
// keeps its original's size, shape (alpha mask) and dominant background color, with the R3 mark
// in place of the T3 one. Run from the repo root on a clean upstream checkout:
//   node branding/r3/generate-icons.mjs
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";

const require = NodeModule.createRequire(NodePath.join(process.cwd(), "package.json"));
let sharp;
try {
  sharp = require("sharp");
} catch {
  const dir = NodeFS.readdirSync("node_modules/.pnpm").find((name) => name.startsWith("sharp@"));
  sharp = require(NodePath.join(process.cwd(), "node_modules/.pnpm", dir, "node_modules/sharp"));
}

export const R_PATH =
  "M15.5309 37H42.6C55.9 37 63.6 44.3 63.6 55.2C63.6 62.7 59.8 68.2 53.3 70.8L64.4 93H50.9L40.5 72.8H28.5V93H15.5309ZM28.5 47.4V62.6H41.9C47.6 62.6 50.5 59.9 50.5 55C50.5 50.1 47.6 47.4 41.9 47.4Z";
export const THREE_PATH =
  "M86.7253 93.96C82.832 93.96 78.9653 93.4533 75.1253 92.44C71.2853 91.3733 68.032 89.88 65.3653 87.96L70.4053 78.04C72.5386 79.5867 75.0186 80.8133 77.8453 81.72C80.672 82.6267 83.5253 83.08 86.4053 83.08C89.6586 83.08 92.2186 82.44 94.0853 81.16C95.952 79.88 96.8853 78.12 96.8853 75.88C96.8853 73.7467 96.0586 72.0667 94.4053 70.84C92.752 69.6133 90.0853 69 86.4053 69H80.4853V60.44L96.0853 42.76L97.5253 47.4H68.1653V37H107.365V45.4L91.8453 63.08L85.2853 59.32H89.0453C95.9253 59.32 101.125 60.8667 104.645 63.96C108.165 67.0533 109.925 71.0267 109.925 75.88C109.925 79.0267 109.099 81.9867 107.445 84.76C105.792 87.48 103.259 89.6933 99.8453 91.4C96.432 93.1067 92.0586 93.96 86.7253 93.96Z";
// The glyphs' bounding box in the wordmark's coordinates.
const GLYPHS = { x: 15.5309, y: 37, w: 94.3941, h: 56.96 };

const PNGS = [
  "assets/prod/black-ios-1024.png",
  "assets/prod/black-macos-1024.png",
  "assets/prod/black-universal-1024.png",
  "assets/prod/t3-black-web-apple-touch-180.png",
  "assets/prod/t3-black-web-favicon-16x16.png",
  "assets/prod/t3-black-web-favicon-32x32.png",
  "assets/prod/t3-black-web-icon-192x192.png",
  "assets/prod/t3-black-web-icon-512x512.png",
  "assets/nightly/nightly-ios-1024.png",
  "assets/nightly/nightly-macos-1024.png",
  "assets/nightly/nightly-universal-1024.png",
  "assets/nightly/nightly-web-apple-touch-180.png",
  "assets/nightly/nightly-web-favicon-16x16.png",
  "assets/nightly/nightly-web-favicon-32x32.png",
  "assets/nightly/nightly-web-icon-192x192.png",
  "assets/nightly/nightly-web-icon-512x512.png",
  "assets/dev/blueprint-ios-1024.png",
  "assets/dev/blueprint-macos-1024.png",
  "assets/dev/blueprint-universal-1024.png",
  "assets/dev/blueprint-web-apple-touch-180.png",
  "assets/dev/blueprint-web-favicon-16x16.png",
  "assets/dev/blueprint-web-favicon-32x32.png",
  "assets/dev/blueprint-web-icon-192x192.png",
  "assets/dev/blueprint-web-icon-512x512.png",
  "apps/web/public/apple-touch-icon.png",
  "apps/web/public/favicon-16x16.png",
  "apps/web/public/favicon-32x32.png",
  "apps/web/public/icon-192x192.png",
  "apps/web/public/icon-512x512.png",
];
// Each ICO is rebuilt from the 1024 icon of its channel.
const ICOS = {
  "assets/prod/t3-black-windows.ico": "assets/prod/black-universal-1024.png",
  "assets/prod/t3-black-web-favicon.ico": "assets/prod/black-universal-1024.png",
  "assets/nightly/nightly-windows.ico": "assets/nightly/nightly-universal-1024.png",
  "assets/nightly/nightly-web-favicon.ico": "assets/nightly/nightly-universal-1024.png",
  "assets/dev/blueprint-windows.ico": "assets/dev/blueprint-universal-1024.png",
  "assets/dev/blueprint-web-favicon.ico": "assets/dev/blueprint-universal-1024.png",
  "apps/web/public/favicon.ico": "assets/dev/blueprint-universal-1024.png",
};
const MARKS = [
  "apps/mobile/assets/android-icon-foreground.png",
  "apps/mobile/assets/android-icon-mark.png",
  "apps/mobile/assets/android-notification-icon.png",
];
// The welcome animation's extruded mark, dark and light: face gradient stops, then side color.
const WELCOME_MARKS = {
  "apps/mobile/assets/welcome-motion/mark.png": [
    ["#ffffff", "#ffffff", "#a9cdf2", "#f4f9ff"],
    "#2f8fe6",
  ],
  "apps/mobile/assets/welcome-motion/light/mark.png": [
    ["#26262b", "#0a0a0c", "#000000", "#1b1b1f"],
    "#8f919c",
  ],
};
const OUT = "branding/r3";
// The dev channel's blueprint art, which apps/web/public also uses.
const isBlueprint = (path) => path.startsWith("assets/dev/") || path.startsWith("apps/web/public/");

const T_PATH = "M33.4509 93V47.56H15.5309V37H64.3309V47.56H46.4109V93H33.4509Z";
const WORK = 1024;

/** Coverage (0-255) of one glyph path drawn with the wordmark-to-pixel transform. */
async function coverage(path, transform, stroke = 0) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WORK}" height="${WORK}">
<rect width="100%" height="100%" fill="black"/>
<path transform="${transform}" d="${path}" fill="white" fill-rule="evenodd" stroke="white" stroke-width="${stroke}" stroke-linejoin="round"/></svg>`;
  return sharp(Buffer.from(svg)).extractChannel(0).raw().toBuffer();
}

/** Points of the T3 glyphs, in wordmark units, sorted into inside and just outside the glyphs. */
async function glyphSamples(step) {
  const res = 8;
  const pad = 4;
  const w = Math.ceil((GLYPHS.w + 2 * pad) * res);
  const h = Math.ceil((GLYPHS.h + 2 * pad) * res);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
<rect width="100%" height="100%" fill="black"/>
<g transform="scale(${res}) translate(${pad - GLYPHS.x} ${pad - GLYPHS.y})" fill="white">
<path d="${T_PATH}"/><path d="${THREE_PATH}"/></g></svg>`;
  const mask = await sharp(Buffer.from(svg)).extractChannel(0).raw().toBuffer();
  const inside = [];
  const outside = [];
  for (let v = 0; v < GLYPHS.h + 2 * pad; v += step)
    for (let u = 0; u < GLYPHS.w + 2 * pad; u += step) {
      const m = mask[Math.round(v * res) * w + Math.round(u * res)];
      const point = [u - pad + GLYPHS.x, v - pad + GLYPHS.y];
      if (m === 255) inside.push(point);
      else if (m === 0) outside.push(point);
    }
  return { inside, outside };
}
const COARSE = await glyphSamples(2);
const FINE = await glyphSamples(0.75);

/** Finds where the T3 glyphs sit by matching them against the image's brightness. */
function locateGlyphs(lum, size) {
  const score = ({ inside, outside }, s, tx, ty) => {
    const mean = (points) => {
      let sum = 0;
      for (const [u, v] of points) {
        const x = Math.round(tx + u * s);
        const y = Math.round(ty + v * s);
        sum += x < 0 || y < 0 || x >= size || y >= size ? 0 : lum[y * size + x];
      }
      return sum / points.length;
    };
    return mean(inside) - mean(outside);
  };
  let best = { value: -Infinity };
  const consider = (samples, s, cx, cy) => {
    const tx = cx - (GLYPHS.x + GLYPHS.w / 2) * s;
    const ty = cy - (GLYPHS.y + GLYPHS.h / 2) * s;
    const value = score(samples, s, tx, ty);
    if (value > best.value) best = { value, s, cx, cy, tx, ty };
  };
  for (let wf = 0.3; wf <= 0.85; wf += 0.01)
    for (let cx = size * 0.35; cx <= size * 0.65; cx += size / 128)
      for (let cy = size * 0.35; cy <= size * 0.65; cy += size / 128)
        consider(COARSE, (wf * size) / GLYPHS.w, cx, cy);
  return best;
}

/**
 * Swaps the T for an R in place: the T is erased by interpolating each column between the
 * background just above and below the glyphs, and the R is drawn in the T's own per-row color,
 * so the background art, the 3, the glyph shading and the icon's shape all stay as they were.
 */
async function renderIcon(source, textured) {
  const { width, height } = await sharp(source).metadata();
  const data = await sharp(source)
    .ensureAlpha()
    .resize(WORK, WORK, { kernel: "lanczos3" })
    .raw()
    .toBuffer();
  const px = (x, y) => (y * WORK + x) * 4;
  const small = 256;
  const lumSmall = await sharp(data, { raw: { width: WORK, height: WORK, channels: 4 } })
    .resize(small, small)
    .flatten({ background: "#000" })
    .greyscale()
    .raw()
    .toBuffer();
  const rough = locateGlyphs(lumSmall, small);
  const lum = new Float32Array(WORK * WORK);
  for (let i = 0; i < WORK * WORK; i += 1)
    lum[i] = ((data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3) * (data[i * 4 + 3] / 255);
  const k = WORK / small;
  const { s: scale, tx, ty } = refine(lum, rough.s * k, rough.cx * k, rough.cy * k);
  const transform = `translate(${tx} ${ty}) scale(${scale})`;
  const erase = await coverage(T_PATH, transform, 5);
  const exact = await coverage(T_PATH, transform);
  const draw = await coverage(R_PATH, transform);
  const glyphColor = [];
  for (let y = 0; y < WORK; y += 1) {
    let [r, g, b, n] = [0, 0, 0, 0];
    for (let x = 0; x < WORK; x += 1) {
      if (exact[y * WORK + x] < 255) continue;
      const i = px(x, y);
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n += 1;
    }
    glyphColor.push(n ? [r / n, g / n, b / n] : null);
  }
  // The T's crossbar ends in a thin bevel that the R's bowl would inherit as a line across it.
  // A running median over about three wordmark units of rows drops that edge and keeps the
  // vertical shading gradient.
  const half = Math.ceil(scale * 1.5);
  const rowColor = glyphColor.map((color, y) => {
    if (!color) return null;
    const window = glyphColor.slice(Math.max(0, y - half), y + half + 1).filter(Boolean);
    return [0, 1, 2].map((c) => {
      const sorted = window.map((w) => w[c]).sort((p, q) => p - q);
      return sorted[sorted.length >> 1];
    });
  });
  const pad = Math.ceil(scale * 3);
  const top = Math.max(0, Math.round(ty + GLYPHS.y * scale) - pad);
  const bottom = Math.min(WORK - 1, Math.round(ty + (GLYPHS.y + GLYPHS.h) * scale) + pad);
  const rightLimit = Math.round(tx + 64.9 * scale);
  const left = Math.max(0, Math.round(tx + GLYPHS.x * scale) - pad);
  // The T is erased by filling the pixels under it from the art around it. A per-column blend
  // between the rows above and below the glyphs left a T-shaped gradient wherever the art
  // changes across the T, such as the nightly icon's clouds.
  const covered = (x, y) => erase[y * WORK + x] > 0;
  const original = Buffer.from(data);
  // Offset copy, for textured art (the blueprint grid): copy each covered pixel from the left and
  // right offsets where the uncovered art around the T best matches itself, searched on the small
  // luminance image. A pixel with no uncovered copy blends the nearest uncovered pixel in each of
  // the four directions, weighted by inverse distance.
  const coveredSmall = (x, y) =>
    covered(Math.min(WORK - 1, Math.round(x * k)), Math.min(WORK - 1, Math.round(y * k)));
  const bestShift = (sign) => {
    let best = { cost: Infinity, dx: 0, dy: 0 };
    const [x0, x1, y0, y1] = [left / k, rightLimit / k, top / k, bottom / k].map(Math.round);
    for (let dx = 2; dx < small * 0.35; dx += 1)
      for (let dy = -Math.round(dx * 0.6); dy <= Math.round(dx * 0.6); dy += 1) {
        let cost = 0;
        let n = 0;
        for (let y = y0; y <= y1; y += 1)
          for (let x = x0; x < x1; x += 1) {
            const [sx, sy] = [x - sign * dx, y - dy];
            if (sx < 0 || sy < 0 || sx >= small || sy >= small) continue;
            if (coveredSmall(x, y) || coveredSmall(sx, sy)) continue;
            cost += Math.abs(lumSmall[y * small + x] - lumSmall[sy * small + sx]);
            n += 1;
          }
        if (n > 200 && cost / n < best.cost) best = { cost: cost / n, dx: sign * dx, dy };
      }
    return [Math.round(best.dx * k), Math.round(best.dy * k)];
  };
  const shifts = [bestShift(1), bestShift(-1)];
  /** Distance to the first uncovered pixel along the row, toward one side. */
  const reach = (x, y, step) => {
    let d = 0;
    while (x + d * step >= 0 && x + d * step < WORK && covered(x + d * step, y)) d += 1;
    return d;
  };
  const copyFilled = Buffer.from(original);
  for (let y = top + 1; y < bottom; y += 1) {
    for (let x = left; x < rightLimit; x += 1) {
      const e = erase[y * WORK + x] / 255;
      if (!e) continue;
      // The copy from the left counts more near the gap's left side, and the other near its right.
      const weights = [1 / (reach(x, y, -1) + 1), 1 / (reach(x, y, 1) + 1)];
      const copies = shifts
        .map(([dx, dy], side) => [x - dx, y - dy, weights[side]])
        .filter(([sx, sy]) => sx >= 0 && sy >= 0 && sx < WORK && sy < WORK && !covered(sx, sy));
      if (copies.length) {
        const i = px(x, y);
        const total = copies.reduce((sum, [, , w]) => sum + w, 0);
        for (let c = 0; c < 3; c += 1) {
          const fill =
            copies.reduce((sum, [sx, sy, w]) => sum + original[px(sx, sy) + c] * w, 0) / total;
          copyFilled[i + c] = original[i + c] * (1 - e) + fill * e;
        }
        continue;
      }
      const sources = [];
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        let [sx, sy] = [x + dx, y + dy];
        while (sx >= left && sx < rightLimit && sy >= top && sy <= bottom && covered(sx, sy)) {
          sx += dx;
          sy += dy;
        }
        if (sx < left || sx >= rightLimit || sy < top || sy > bottom) continue;
        sources.push([px(sx, sy), 1 / (Math.abs(sx - x) + Math.abs(sy - y))]);
      }
      const total = sources.reduce((sum, [, w]) => sum + w, 0);
      if (!total) continue;
      const i = px(x, y);
      for (let c = 0; c < 3; c += 1) {
        let fill = 0;
        for (const [j, w] of sources) fill += original[j + c] * w;
        copyFilled[i + c] = original[i + c] * (1 - e) + (fill / total) * e;
      }
    }
  }
  // Edge-directed fill: interpolates along whichever direction has the most alike uncovered
  // ends, so an edge in the art (a cloud's rim) continues through the gap at its own slope.
  const lineFilled = Buffer.from(original);
  const angles = Array.from({ length: 16 }, (_, n) => (n * Math.PI) / 16);
  const march = (x, y, ux, uy) => {
    for (let d = 1; d < WORK; d += 1) {
      const sx = Math.round(x + ux * d);
      const sy = Math.round(y + uy * d);
      if (sx < left || sx >= rightLimit || sy < top || sy > bottom) return null;
      if (!covered(sx, sy)) return [px(sx, sy), d];
    }
    return null;
  };
  for (let y = top + 1; y < bottom; y += 1)
    for (let x = left; x < rightLimit; x += 1) {
      const e = erase[y * WORK + x] / 255;
      if (!e) continue;
      let best = null;
      for (const angle of angles) {
        const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
        const a = march(x, y, ux, uy);
        const b = a && march(x, y, -ux, -uy);
        if (!b) continue;
        let diff = 0;
        for (let c = 0; c < 3; c += 1) diff += Math.abs(original[a[0] + c] - original[b[0] + c]);
        const cost = diff + (a[1] + b[1]) * 0.02;
        if (!best || cost < best.cost) best = { cost, a, b };
      }
      if (!best) {
        for (let c = 0; c < 3; c += 1) lineFilled[px(x, y) + c] = copyFilled[px(x, y) + c];
        continue;
      }
      const [[ia, da], [ib, db]] = [best.a, best.b];
      const i = px(x, y);
      for (let c = 0; c < 3; c += 1) {
        const fill = (original[ia + c] * db + original[ib + c] * da) / (da + db);
        lineFilled[i + c] = original[i + c] * (1 - e) + fill * e;
      }
    }
  // The blueprint grid is fine texture that only the offset copy carries through the gap; the
  // smooth art of the other channels takes the edge-directed fill.
  (textured ? copyFilled : lineFilled).copy(data);
  const nearestColor = (y) => {
    for (let d = 0; d < WORK; d += 1) {
      const color = rowColor[y - d] ?? rowColor[y + d];
      if (color) return color;
    }
    return [255, 255, 255];
  };
  for (let y = 0; y < WORK; y += 1) {
    for (let x = 0; x < rightLimit; x += 1) {
      const d = draw[y * WORK + x] / 255;
      if (!d) continue;
      const i = px(x, y);
      const color = nearestColor(y);
      for (let c = 0; c < 3; c += 1) data[i + c] = data[i + c] * (1 - d) + color[c] * d;
    }
  }
  return sharp(data, { raw: { width: WORK, height: WORK, channels: 4 } })
    .resize(width, height, { kernel: "lanczos3" })
    .png()
    .toBuffer();
}

function refine(lum, s0, cx0, cy0) {
  let best = { value: -Infinity };
  for (let s = s0 * 0.97; s <= s0 * 1.03; s += s0 * 0.002)
    for (let cx = cx0 - 6; cx <= cx0 + 6; cx += 1)
      for (let cy = cy0 - 6; cy <= cy0 + 6; cy += 1) {
        const tx = cx - (GLYPHS.x + GLYPHS.w / 2) * s;
        const ty = cy - (GLYPHS.y + GLYPHS.h / 2) * s;
        let inside = 0;
        for (const [u, v] of FINE.inside)
          inside += lum[Math.round(ty + v * s) * WORK + Math.round(tx + u * s)];
        let outside = 0;
        for (const [u, v] of FINE.outside)
          outside += lum[Math.round(ty + v * s) * WORK + Math.round(tx + u * s)];
        const value = inside / FINE.inside.length - outside / FINE.outside.length;
        if (value > best.value) best = { value, s, tx, ty };
      }
  return best;
}

/** An ICO holding PNG images, which Windows Vista and later read. */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...pngs.map(({ png }) => png)]);
}

/** The Android launcher and status bar marks: the glyphs alone, where the originals have them. */
async function renderMark(source) {
  const { width, height } = await sharp(source).metadata();
  const { info } = await sharp(source).trim().toBuffer({ resolveWithObject: true });
  const scale = info.width / GLYPHS.w;
  const x = -info.trimOffsetLeft - GLYPHS.x * scale;
  const y = -info.trimOffsetTop - GLYPHS.y * scale;
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<g transform="translate(${x} ${y}) scale(${scale})" fill="white"><path d="${R_PATH}"/><path d="${THREE_PATH}"/></g></svg>`),
  )
    .png()
    .toBuffer();
}

async function renderWelcomeMark(source, [stops, side]) {
  const { width, height } = await sharp(source).metadata();
  const { info } = await sharp(source).trim().toBuffer({ resolveWithObject: true });
  const depth = 12;
  const scale = Math.min(info.width / GLYPHS.w, (info.height - depth) / GLYPHS.h);
  const x = -info.trimOffsetLeft - GLYPHS.x * scale;
  const y = -info.trimOffsetTop - GLYPHS.y * scale;
  const glyphs = `<path d="${R_PATH}"/><path d="${THREE_PATH}"/>`;
  const sides = Array.from(
    { length: depth },
    (_, step) =>
      `<g transform="translate(${x + (depth - step) * 0.25} ${y + depth - step}) scale(${scale})" fill="${side}">${glyphs}</g>`,
  );
  const gradient = stops.map(
    (color, index) => `<stop offset="${index / (stops.length - 1)}" stop-color="${color}"/>`,
  );
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<linearGradient id="face" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${GLYPHS.y}" y2="${GLYPHS.y + GLYPHS.h}">${gradient.join("")}</linearGradient>
${sides.join("")}<g transform="translate(${x} ${y}) scale(${scale})" fill="url(#face)">${glyphs}</g></svg>`),
  )
    .png()
    .toBuffer();
}

function write(path, buffer) {
  const target = NodePath.join(OUT, path);
  NodeFS.mkdirSync(NodePath.dirname(target), { recursive: true });
  NodeFS.writeFileSync(target, buffer);
}

for (const path of PNGS)
  write(path, await renderIcon(NodeFS.readFileSync(path), isBlueprint(path)));
for (const [path, source] of Object.entries(ICOS)) {
  const master = await renderIcon(NodeFS.readFileSync(source), isBlueprint(source));
  const pngs = await Promise.all(
    [16, 24, 32, 48, 64, 128, 256].map(async (size) => ({
      size,
      png: await sharp(master).resize(size, size).png().toBuffer(),
    })),
  );
  write(path, ico(pngs));
}
for (const [path, style] of Object.entries(WELCOME_MARKS))
  write(path, await renderWelcomeMark(NodeFS.readFileSync(path), style));
for (const path of MARKS) write(path, await renderMark(NodeFS.readFileSync(path)));
console.log(
  `wrote ${PNGS.length + Object.keys(ICOS).length + MARKS.length + Object.keys(WELCOME_MARKS).length} files to ${OUT}`,
);
