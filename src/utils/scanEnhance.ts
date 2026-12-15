import { makeCanvas, validCorners, type Corners, type Point } from './examScan';

export type ScanTone = 'original' | 'color' | 'gray' | 'mono';
const limit = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const luminance = (r: number, g: number, b: number) => .299 * r + .587 * g + .114 * b;
type Edge = { m: number; b: number };
type Hit = { t: number; p: number; strength: number };

/** Fit one line on each side from sustained paper/background transitions.
 * Broken or frame-clipped sides do not get invented. Work on a small preview. */
export function detectPaperCorners(canvas: HTMLCanvasElement): Corners | null {
  const scale = Math.min(1, 440 / Math.max(canvas.width, canvas.height));
  const sample = makeCanvas(canvas.width * scale, canvas.height * scale);
  const { width: w, height: h } = sample;
  if (Math.min(w, h) < 80) return null;
  const ctx = sample.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  sample.width = sample.height = 1;
  function fit(vertical: boolean, reversed: boolean): Edge | null {
    const n = vertical ? w : h, along = vertical ? h : w;
    const groups: Hit[][] = [];
    const depth = Math.floor(n * .27);
    const bands = 39;
    for (let s = 0; s < bands; s++) {
      const a = Math.round((.12 + .76 * s / (bands - 1)) * (along - 1));
      const get = (p: number, delta = 0) => {
        const v = reversed ? n - 1 - p : p;
        const i = 4 * (vertical ? (a + delta) * w + v : v * w + a + delta);
        return luminance(pixels[i], pixels[i + 1], pixels[i + 2]);
      };
      const hits: Hit[] = [];
      for (let p = 3; p <= depth; p++) {
        let inner = 0, outer = 0, innerFar = 0;
        for (const d of [-2, 0, 2]) {
          inner += get(p + 2, d);
          outer += get(p - 2, d);
          innerFar += get(p + 6, d);
        }
        inner /= 3; outer /= 3; innerFar /= 3;
        const jump = Math.min(inner, innerFar + 6) - outer;
        if (jump < 15 || inner < 132 || innerFar < 129) continue;
        hits.push({ t: a / (along - 1), p: p / (n - 1), strength: Math.min(jump, 72) });
      }
      // Keep strong candidates and the first plausible outer edge.
      const top = [...hits].sort((a, b) => b.strength - a.strength);
      const distinct: Hit[] = hits.length ? [hits[0]] : [];
      for (const hit of top) if (distinct.length < 5 && distinct.every(x => Math.abs(x.p - hit.p) > .018)) distinct.push(hit);
      groups.push(distinct);
    }
    const tolerance = Math.max(.011, 2.9 / n);
    let best: { line: Edge; score: number; hits: Hit[] } | null = null;
    for (let j = 0; j < 14; j += 2) for (let k = 25; k < bands; k += 2) {
      for (const a of groups[j]) for (const b of groups[k]) {
        const m = (b.p - a.p) / (b.t - a.t), intercept = a.p - m * a.t;
        if (Math.abs(m) > .33 || Math.min(intercept, intercept + m) < -.017 || Math.max(intercept, intercept + m) > .33) continue;
        const supporting: Hit[] = [];
        let score = 0;
        for (const group of groups) {
          const at = group.filter(hit => Math.abs(hit.p - (m * hit.t + intercept)) <= tolerance)
            .sort((a, b) => Math.abs(a.p - (m * a.t + intercept)) - Math.abs(b.p - (m * b.t + intercept)))[0];
          if (at) { supporting.push(at); score += .8 + at.strength / 100 - at.p * 1.25; }
        }
        if (supporting.length < bands * .59 || supporting.at(-1)!.t - supporting[0].t < .60) continue;
        const bins = [0, 0, 0];
        for (const hit of supporting) bins[Math.min(2, Math.floor(hit.t * 3))]++;
        if (bins.some(x => x < 3)) continue;
        if (!best || score > best.score) best = { line: { m, b: intercept }, score, hits: supporting };
      }
    }
    if (!best) return null;
    const a = best.hits;
    const u = a.reduce((v, q) => v + q.t, 0) / a.length;
    const v = a.reduce((v, q) => v + q.p, 0) / a.length;
    const d = a.reduce((v, q) => v + (q.t - u) ** 2, 0);
    const m = d ? a.reduce((sum, q) => sum + (q.t - u) * (q.p - v), 0) / d : best.line.m;
    // Bias outward by a few preview pixels so thin content at the margin survives.
    const b = v - m * u - Math.max(.006, 2.4 / n);
    return reversed ? { m: -m, b: 1 - b } : { m, b };
  }
  const l = fit(true, false), r = fit(true, true), t = fit(false, false), b = fit(false, true);
  if (!l || !r || !t || !b) return null;
  const intersect = (x: Edge, y: Edge): Point => {
    const xx = (x.m * y.b + x.b) / (1 - x.m * y.m);
    return { x: xx, y: y.m * xx + y.b };
  };
  const raw = [intersect(l, t), intersect(r, t), intersect(r, b), intersect(l, b)];
  if (raw.some(p => p.x < -.025 || p.x > 1.025 || p.y < -.025 || p.y > 1.025)) return null;
  const result = raw.map(p => ({ x: limit(p.x, 0, 1), y: limit(p.y, 0, 1) })) as Corners;
  const [p, q, s, u] = result;
  const area = result.reduce((sum, a, i) => { const b = result[(i + 1) % 4]; return sum + a.x * b.y - b.x * a.y; }, 0) / 2;
  return validCorners(result) && area > .55 && q.x - p.x > .54 && s.x - u.x > .54
    && u.y - p.y > .56 && s.y - q.y > .56 ? result : null;
}

/** Estimate light from the bright, near-neutral part of each tile, not from
 * dark letters or saturated chart cells. Full-size text remains untouched by blur. */
export function enhanceDocument(canvas: HTMLCanvasElement, tone: ScanTone) {
  if (tone === 'original') return;
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { data } = ctx.getImageData(0, 0, w, h);
  const gx = Math.max(8, Math.min(24, Math.round(16 * w / Math.min(w, h))));
  const gy = Math.max(8, Math.min(24, Math.round(16 * h / Math.min(w, h))));
  const maps = new Float32Array(gx * gy);
  const refSample: number[] = [];
  for (let sy = 0; sy < gy; sy++) for (let sx = 0; sx < gx; sx++) {
    const levels: number[] = [];
    for (let y = 0; y < 19; y++) for (let x = 0; x < 19; x++) {
      const py = limit(Math.floor((sy + (y + .5) / 19) * h / gy), 0, h - 1);
      const px = limit(Math.floor((sx + (x + .5) / 19) * w / gx), 0, w - 1);
      const p = 4 * (py * w + px);
      const [r, g, b] = [data[p], data[p + 1], data[p + 2]];
      if (Math.max(r, g, b) - Math.min(r, g, b) <= 44) levels.push(luminance(r, g, b));
    }
    if (levels.length > 45) {
      levels.sort((a, b) => a - b);
      const value = levels[Math.floor(levels.length * .86)];
      if (value > 115) { maps[sy * gx + sx] = value; refSample.push(value); }
    }
  }
  refSample.sort((a, b) => a - b);
  const base = refSample[Math.floor(refSample.length * .63)] || 205;
  const grid = maps.map((level, i) => {
    const cx = i % gx, cy = Math.floor(i / gx);
    let sum = 0, wt = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const a = maps[limit(cy + dy, 0, gy - 1) * gx + limit(cx + dx, 0, gx - 1)];
      if (a < Math.max(126, base - 61)) continue;
      const weight = dx === 0 && dy === 0 ? 8 : 1 / (Math.abs(dx) + Math.abs(dy));
      sum += a * weight; wt += weight;
    }
    return wt ? sum / wt : base;
  });
  const mix = (a: number, b: number, f: number) => a * (1 - f) + b * f;
  const xIndex = new Int32Array(w), xWeight = new Float32Array(w);
  for (let x = 0; x < w; x++) { const g = limit((x + .5) * gx / w - .5, 0, gx - 1); xIndex[x] = Math.floor(g); xWeight[x] = g - xIndex[x]; }
  for (let y = 0, p = 0; y < h; y++) {
    const at = limit((y + .5) * gy / h - .5, 0, gy - 1), y0 = Math.floor(at), y1 = Math.min(gy - 1, y0 + 1);
    for (let x = 0; x < w; x++, p += 4) {
      const a = xIndex[x], b = Math.min(gx - 1, a + 1), wx = xWeight[x];
      const bg = mix(mix(grid[y0 * gx + a], grid[y0 * gx + b], wx), mix(grid[y1 * gx + a], grid[y1 * gx + b], wx), at - y0);
      const r = data[p], g = data[p + 1], bl = data[p + 2];
      const l = luminance(r, g, bl);
      const saturation = Math.max(r, g, bl) - Math.min(r, g, bl);
      const scale = limit(242 / bg, .97, 1.62);
      const ratio = l * scale;
      const light = l + (ratio - l) * (saturation > 48 ? .30 : .88);
      const out = light > 221 ? 221 + (light - 221) * 1.37 : light < 150 ? light * .92 : 138 + (light - 150) * (83 / 71);
      if (tone === 'mono') {
        const ink = l / bg;
        data[p] = data[p + 1] = data[p + 2] = limit((ink - .54) * 255 / .31, 0, 255);
      } else if (tone === 'gray') data[p] = data[p + 1] = data[p + 2] = out;
      else {
        const shift = (out - l) * (saturation > 48 ? .73 : 1);
        data[p] = r + shift; data[p + 1] = g + shift; data[p + 2] = bl + shift;
      }
    }
  }
  ctx.putImageData(new ImageData(data, w, h), 0, 0);
}

/** Use sustained, near-horizontal dark printed strokes as a fallback. This
 * returns orientation only, never a crop, when the physical page is clipped. */
export function detectTextTilt(canvas: HTMLCanvasElement): number {
  const scale = Math.min(1, 430 / Math.max(canvas.width, canvas.height));
  const c = makeCanvas(canvas.width * scale, canvas.height * scale);
  const { width: w, height: h } = c;
  if (Math.min(w, h) < 95) return 0;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, w, h);
  const bytes = ctx.getImageData(0, 0, w, h).data;
  c.width = c.height = 1;
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = luminance(bytes[i * 4], bytes[i * 4 + 1], bytes[i * 4 + 2]);
  const edges: Array<[number, number, number]> = [];
  for (let y = Math.round(h * .065); y < h * .93; y++) for (let x = Math.round(w * .12); x < w * .88; x += 2) {
    const j = y * w + x;
    const d = gray[j + w] - gray[j - w];
    if (d > 24 && gray[j - w] < 163 && d > 1.3 * Math.abs(gray[j + 1] - gray[j - 1])) {
      edges.push([x - (w - 1) / 2, y + 40, Math.min(58, d)]);
    }
  }
  if (edges.length < 150) return 0;
  const size = h + 80;
  function project(angle: number) {
    const tg = Math.tan(angle * Math.PI / 180);
    const bins = new Float32Array(size);
    for (const [x, y, weight] of edges) {
      const at = y - x * tg, j = Math.floor(at), f = at - j;
      if (j >= 0 && j + 1 < size) { bins[j] += weight * (1 - f); bins[j + 1] += weight * f; }
    }
    const peaks: Array<[number, number]> = [];
    for (let i = 3; i < size - 3; i++) {
      if (bins[i] < bins[i - 1] || bins[i] < bins[i + 1]) continue;
      peaks.push([i, bins[i] + .5 * (bins[i - 1] + bins[i + 1])]);
    }
    const strong: Array<[number, number]> = [];
    for (const peak of peaks.sort((a, b) => b[1] - a[1])) {
      if (peak[1] >= w * 2.6 && strong.every(other => Math.abs(peak[0] - other[0]) > 6)) strong.push(peak);
      if (strong.length === 10) break;
    }
    return { score: strong.reduce((sum, [, weight], i) => sum + weight / (1 + .10 * i), 0), strong };
  }
  const baseline = project(0);
  let best = { angle: 0, ...baseline };
  for (let step = -36; step <= 36; step++) {
    const angle = step / 5;
    if (angle === 0) continue;
    const evidence = project(angle);
    if (evidence.score > best.score && evidence.strong.length >= 4) best = { angle, ...evidence };
  }
  if (Math.abs(best.angle) < .65 || Math.abs(best.angle) >= 7.2 || best.score < baseline.score * 1.14) return 0;
  const ys = best.strong.map(([y]) => y);
  return Math.max(...ys) - Math.min(...ys) > h * .25 ? -best.angle : 0;
}

export function straightenWithoutCrop(source: HTMLCanvasElement, degrees: number) {
  const angle = degrees * Math.PI / 180;
  const sin = Math.abs(Math.sin(angle)), cos = Math.abs(Math.cos(angle));
  const w = Math.ceil(source.width * cos + source.height * sin);
  const h = Math.ceil(source.width * sin + source.height * cos);
  const scale = Math.min(1, 3200 / Math.max(w, h), Math.sqrt(5_000_000 / (w * h)));
  const result = makeCanvas(w * scale, h * scale);
  const ctx = result.getContext('2d', { alpha: false, willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, result.width, result.height);
  ctx.translate(result.width / 2, result.height / 2);
  ctx.scale(scale, scale);
  ctx.rotate(angle);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return result;
}
