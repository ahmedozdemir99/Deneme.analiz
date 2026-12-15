import { makeCanvas } from './examScan';

export type WarpMesh = ReadonlyArray<number>;
const columns = 9;
const rows = 7;
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Detect vertical displacement across the page by matching nearby printed
 * baselines against the center at several heights. No edit on weak matches. */
export function estimatePageWarp(source: HTMLCanvasElement): WarpMesh | null {
  const scale = Math.min(1, 540 / Math.max(source.width, source.height));
  const sample = makeCanvas(source.width * scale, source.height * scale);
  const { width: w, height: h } = sample;
  if (w < 130 || h < 130) return null;
  const ctx = sample.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  sample.width = sample.height = 1;
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = .299 * rgba[i * 4] + .587 * rgba[i * 4 + 1] + .114 * rgba[i * 4 + 2];
  const profiles = Array.from({ length: columns }, (_, c) => {
    const center = (.08 + .84 * c / (columns - 1)) * w;
    const edge = new Float32Array(h);
    const radius = Math.max(5, Math.round(w * .048));
    for (let y = 2; y < h - 2; y++) for (let x = Math.ceil(center - radius); x < center + radius; x++) {
      const at = y * w + x;
      const vertical = Math.abs(gray[at + w] - gray[at - w]);
      const horizontal = Math.abs(gray[at + 1] - gray[at - 1]);
      if (vertical > 18 && vertical > horizontal * 1.4) edge[y] += Math.min(90, vertical);
    }
    return edge.map((value, y) => (value * .66 + ((edge[y - 1] ?? 0) + (edge[y + 1] ?? 0)) * .17));
  });
  const warp: Array<number | null> = Array.from({ length: columns * rows }, () => null);
  const mid = (columns - 1) / 2;
  const maxShift = Math.round(h * .038);
  let solid = 0;
  let useful = 0;
  for (let r = 0; r < rows; r++) {
    const y = (.12 + .76 * r / (rows - 1)) * h;
    const low = Math.max(maxShift + 2, Math.floor(y - h * .095));
    const high = Math.min(h - maxShift - 2, Math.ceil(y + h * .095));
    const reference = profiles[mid];
    const pair = (b: Float32Array, shift: number) => {
      let a1 = 0, b1 = 0, aa = 0, bb = 0, ab = 0;
      const n = high - low;
      for (let i = low; i < high; i++) {
        const a = reference[i], v = b[i + shift];
        a1 += a; b1 += v; aa += a * a; bb += v * v; ab += a * v;
      }
      const sa = aa - a1 * a1 / n, sb = bb - b1 * b1 / n;
      return sa > n * 240 && sb > n * 240 ? (ab - a1 * b1 / n) / Math.sqrt(sa * sb) : 0;
    };
    warp[r * columns + mid] = 0;
    for (let c = 0; c < columns; c++) {
      if (c === mid) continue;
      const scores = Array.from({ length: 2 * maxShift + 1 }, (_, i) => ({ k: i - maxShift, score: pair(profiles[c], i - maxShift) }));
      const best = scores.reduce((a, b) => b.score - .008 * Math.abs(b.k) > a.score - .008 * Math.abs(a.k) ? b : a);
      const next = Math.max(...scores.filter(s => Math.abs(s.k - best.k) > 4).map(s => s.score));
      if (best.score < .48 || best.score - next < .07 || Math.abs(best.k) >= maxShift) continue;
      warp[r * columns + c] = best.k / h;
      solid++;
      if (Math.abs(best.k) >= 2) useful++;
    }
  }
  const usefulBands = Array.from({ length: rows }, (_, r) => warp.slice(r * columns, (r + 1) * columns)
    .filter(v => v !== null && Math.abs(v) >= 2 / h).length).filter(n => n >= 2).length;
  if (solid < 13 || useful < 6 || usefulBands < 2) return null;
  return warp.map((value, i) => {
    const r = Math.floor(i / columns), c = i % columns;
    if (c === mid) return 0;
    const nearby = [-1, 1].map(offset => warp[(r + offset) * columns + c]).filter((v): v is number => v != null);
    if (value == null) return nearby.length === 2 && Math.abs(nearby[0] - nearby[1]) < .018
      ? (nearby[0] + nearby[1]) * .4 : 0;
    if (!nearby.length && Math.abs(value) > .015) return value * .45;
    const smooth = nearby.filter(v => Math.abs(v - value) < .024);
    return clamp((value * 2 + smooth.reduce((a, b) => a + b, 0)) / (2 + smooth.length), -.033, .033);
  });
}

export type PageWarp = { mesh: WarpMesh | null; curve: number; pinch: number };
export const NO_WARP: PageWarp = { mesh: null, curve: 0, pinch: 0 };
export const hasPageWarp = (warp: PageWarp) => !!(warp.mesh || warp.curve || warp.pinch);

/** Inverse resampling preserves the outside edges; a correction can't cut
 * through the document. Manual curvature and width compensate distinct folds. */
export function flattenDocument(source: HTMLCanvasElement, settings: PageWarp) {
  const { width: w, height: h } = source;
  const data = source.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const result = makeCanvas(w, h);
  const ctx = result.getContext('2d', { alpha: false, willReadFrequently: true })!;
  const output = ctx.createImageData(w, h);
  for (let y = 0, p = 0; y < h; y++) {
    const v = y / Math.max(1, h - 1);
    const ry = clamp((v - .12) / .76 * (rows - 1), 0, rows - 1);
    const r0 = Math.floor(ry), r1 = Math.min(rows - 1, r0 + 1);
    const verticalSafe = Math.min(1, 8 * v, 8 * (1 - v));
    const centerFold = Math.exp(-((v - .5) ** 2) / .022) * verticalSafe;
    for (let x = 0; x < w; x++, p += 4) {
      const u = x / Math.max(1, w - 1);
      const cx = clamp((u - .08) / .84 * (columns - 1), 0, columns - 1);
      const c0 = Math.floor(cx), c1 = Math.min(columns - 1, c0 + 1);
      const m = settings.mesh;
      const offset = m ? mix(mix(m[r0 * columns + c0], m[r0 * columns + c1], cx - c0),
        mix(m[r1 * columns + c0], m[r1 * columns + c1], cx - c0), ry - r0) : 0;
      const bow = 1 - (2 * u - 1) ** 2;
      const sx = clamp(u + settings.pinch * .0006 * centerFold * Math.sin(2 * Math.PI * u), 0, 1) * (w - 1);
      const sy = clamp(v + (offset + settings.curve * .00065 * bow) * verticalSafe, 0, 1) * (h - 1);
      const lx = Math.floor(sx), ly = Math.floor(sy);
      const wx = sx - lx, wy = sy - ly, a = 4 * (ly * w + lx);
      const dx = lx < w - 1 ? 4 : 0, dy = ly < h - 1 ? 4 * w : 0;
      for (let ch = 0; ch < 3; ch++) output.data[p + ch] = mix(
        mix(data[a + ch], data[a + dx + ch], wx), mix(data[a + dy + ch], data[a + dx + dy + ch], wx), wy);
      output.data[p + 3] = 255;
    }
  }
  ctx.putImageData(output, 0, 0);
  return result;
}
