export type Point = { x: number; y: number };
export type Corners = [Point, Point, Point, Point];
export type Region = { x: number; y: number; width: number; height: number };
export type PageAspect = 'estimate' | 'a4';
export type Rotation = 0 | 90 | 180 | 270;
export type Adjustments = { light: number; contrast: number; sharpness: number };

export const DEFAULT_ADJUSTMENTS: Adjustments = { light: 28, contrast: 12, sharpness: 22 };
export const WHOLE: Region = { x: 0, y: 0, width: 1, height: 1 };
export const FULL_CORNERS: Corners = [
  { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
];

const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n));
const luma = (data: Uint8ClampedArray, i: number) => .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2];

export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error('Tarayıcı görsel işlemeyi desteklemiyor.');
  return ctx;
}

// createImageBitmap is missing or fails on some older phones and WebViews; <img> is the fallback.
async function decodePhoto(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } catch {
      throw new Error('Fotoğraf açılamadı. JPG veya PNG olarak yeniden çekip deneyin.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export async function photoCanvas(file: File, rotation: Rotation, region: Region, maxEdge = 3200) {
  const bitmap = await decodePhoto(file);
  try {
    const sideways = rotation === 90 || rotation === 270;
    const width = sideways ? bitmap.height : bitmap.width;
    const height = sideways ? bitmap.width : bitmap.height;
    const scale = Math.min(1, maxEdge / Math.max(width * region.width, height * region.height),
      Math.sqrt(5_000_000 / (width * height * region.width * region.height)));
    const canvas = makeCanvas(width * region.width * scale, height * region.height * scale);
    const ctx = context(canvas);
    ctx.scale(canvas.width / (width * region.width), canvas.height / (height * region.height));
    ctx.translate(width * (.5 - region.x), height * (.5 - region.y));
    ctx.rotate(rotation * Math.PI / 180);
    ctx.fillStyle = 'white';
    ctx.fillRect(-bitmap.width / 2, -bitmap.height / 2, bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    return canvas;
  } finally {
    if ('close' in bitmap) bitmap.close();
  }
}

export function validCorners(corners: Corners) {
  return corners.every((a, index) => {
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || a.x < 0 || a.x > 1 || a.y < 0 || a.y > 1) return false;
    const b = corners[(index + 1) % 4];
    const c = corners[(index + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > .003;
  });
}

export function straighten(source: HTMLCanvasElement, corners: Corners, aspect: PageAspect = 'estimate') {
  const copy = () => {
    const intact = makeCanvas(source.width, source.height);
    context(intact).drawImage(source, 0, 0);
    return intact;
  };
  if (corners.every((point, index) => point.x === FULL_CORNERS[index].x && point.y === FULL_CORNERS[index].y)) return copy();
  if (!validCorners(corners)) throw new Error('Kırpma köşelerini kâğıdın dört köşesine yerleştir.');

  const distance = (a: Point, b: Point) => Math.hypot((a.x - b.x) * source.width, (a.y - b.y) * source.height);
  const [a, b, c, d] = corners;
  const dx = b.x - c.x, dy = b.y - c.y;
  const ex = d.x - c.x, ey = d.y - c.y;
  const fx = a.x - b.x + c.x - d.x, fy = a.y - b.y + c.y - d.y;
  const determinant = dx * ey - ex * dy;
  const g = (fx * ey - ex * fy) / determinant;
  const h = (dx * fy - fx * dy) / determinant;
  if (![g, h, 1 + g, 1 + h, 1 + g + h].every(Number.isFinite) || Math.min(1 + g, 1 + h, 1 + g + h) <= .005) {
    throw new Error('Köşeler birbirine çok yakın. Dört köşeyi biraz aç.');
  }
  const ax = b.x * (1 + g) - a.x, ay = b.y * (1 + g) - a.y;
  const bx = d.x * (1 + h) - a.x, by = d.y * (1 + h) - a.y;
  const estWidth = (distance(a, b) + distance(d, c)) / 2;
  const estHeight = (distance(a, d) + distance(b, c)) / 2;
  let ratio = estWidth / estHeight;
  if (aspect === 'a4') ratio = ratio > 1 ? 297 / 210 : 210 / 297;
  else {
    // With two measurable vanishing directions, infer the page ratio rather
    // than stretching it to the photographed longest edges. Fall back to
    // paired-edge averages for near-affine images or uncertain focal length.
    const u1 = [(ax - .5 * g) * source.width, (ay - .5 * g) * source.height];
    const u2 = [(bx - .5 * h) * source.width, (by - .5 * h) * source.height];
    const focal2 = -(u1[0] * u2[0] + u1[1] * u2[1]) / (g * h);
    const frame = Math.max(source.width, source.height);
    if (Math.abs(g * h) > .002 && focal2 > (.25 * frame) ** 2 && focal2 < (3 * frame) ** 2) {
      const corrected = Math.hypot(...u1, Math.sqrt(focal2) * g) / Math.hypot(...u2, Math.sqrt(focal2) * h);
      if (corrected > ratio * .65 && corrected < ratio * 1.55) ratio = corrected;
    }
  }
  const area = Math.min(5_000_000, estWidth * estHeight);
  const uncappedWidth = Math.sqrt(area * ratio), uncappedHeight = Math.sqrt(area / ratio);
  const cap = Math.min(1, 3200 / Math.max(uncappedWidth, uncappedHeight));
  const output = makeCanvas(uncappedWidth * cap, uncappedHeight * cap);
  const sourceData = context(source).getImageData(0, 0, source.width, source.height).data;
  const outputCtx = context(output);
  const image = outputCtx.createImageData(output.width, output.height);
  for (let y = 0, out = 0; y < output.height; y++) {
    const v = (y + .5) / output.height;
    for (let x = 0; x < output.width; x++, out += 4) {
      const u = (x + .5) / output.width;
      const w = g * u + h * v + 1;
      const sx = clamp((ax * u + bx * v + a.x) / w) * (source.width - 1);
      const sy = clamp((ay * u + by * v + a.y) / w) * (source.height - 1);
      const ix = Math.floor(sx), iy = Math.floor(sy);
      const wx = sx - ix, wy = sy - iy;
      const stepX = ix < source.width - 1 ? 4 : 0;
      const stepY = iy < source.height - 1 ? source.width * 4 : 0;
      const base = (iy * source.width + ix) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const spot = base + channel;
        const upper = sourceData[spot] + wx * (sourceData[spot + stepX] - sourceData[spot]);
        const lower = sourceData[spot + stepY] + wx * (sourceData[spot + stepY + stepX] - sourceData[spot + stepY]);
        image.data[out + channel] = upper + wy * (lower - upper);
      }
      image.data[out + 3] = 255;
    }
  }
  outputCtx.putImageData(image, 0, 0);
  return output;
}

export function applyAdjustments(canvas: HTMLCanvasElement, settings: Adjustments) {
  if (!settings.light && !settings.contrast && !settings.sharpness) return;
  const { width, height } = canvas;
  const ctx = context(canvas);
  const image = ctx.getImageData(0, 0, width, height);
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = luma(image.data, i * 4);

  // A heavily reduced copy estimates illumination without following individual letters.
  const sample = makeCanvas(18, Math.max(12, Math.min(30, 18 * height / width)));
  const sampleCtx = context(sample);
  sampleCtx.imageSmoothingQuality = 'high';
  sampleCtx.drawImage(canvas, 0, 0, sample.width, sample.height);
  const tones = sampleCtx.getImageData(0, 0, sample.width, sample.height).data;
  const background = makeCanvas(width, height);
  const backCtx = context(background);
  const estimate = sampleCtx.createImageData(sample.width, sample.height);
  for (let y = 0; y < sample.height; y++) {
    for (let x = 0; x < sample.width; x++) {
      let local = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          local = Math.max(local, luma(tones, (clamp(y + dy, sample.height - 1) * sample.width +
            clamp(x + dx, sample.width - 1)) * 4));
        }
      }
      const i = (y * sample.width + x) * 4;
      estimate.data.set([local, local, local, 255], i);
    }
  }
  sampleCtx.putImageData(estimate, 0, 0);
  backCtx.drawImage(sample, 0, 0, width, height);
  const illumination = backCtx.getImageData(0, 0, width, height).data;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const p = 4 * i;
      const center = gray[i];
      const light = Math.min(75, Math.max(0, 237 - illumination[p])) * settings.light / 100;
      const neighbor = (gray[i - (x > 0 ? 1 : 0)] + gray[i + (x < width - 1 ? 1 : 0)] +
        gray[i - (y > 0 ? width : 0)] + gray[i + (y < height - 1 ? width : 0)]) / 4;
      const detail = Math.max(-26, Math.min(26, center - neighbor)) * settings.sharpness / 48;
      const contrast = (center + light - 154) * settings.contrast / 110;
      for (let channel = 0; channel < 3; channel++) image.data[p + channel] += light + detail + contrast;
    }
  }
  ctx.putImageData(image, 0, 0);
  background.width = background.height = 1;
}

export function canvasBlob(canvas: HTMLCanvasElement, quality = .94) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Görsel kaydedilemedi.')), 'image/jpeg', quality);
  });
}

export type Fingerprint = { values: number[]; edges: number[] };

export function fingerprint(canvas: HTMLCanvasElement): Fingerprint {
  const side = 24;
  const thumbnail = makeCanvas(side, side);
  const ctx = context(thumbnail);
  ctx.drawImage(canvas, 0, 0, side, side);
  const { data } = ctx.getImageData(0, 0, side, side);
  const values = Array.from({ length: side * side }, (_, i) => luma(data, i * 4));
  const sorted = [...values].sort((a, b) => a - b);
  const background = sorted[Math.floor(sorted.length * .78)];
  const edges = values.map((value, i) => Math.max(0, value - (values[i + 1] ?? value)));
  return { values: values.map(value => Math.max(0, background - value)), edges };
}

export function similar(a: Fingerprint, b: Fingerprint) {
  const difference = a.values.reduce((sum, value, i) => sum + Math.abs(value - b.values[i]), 0) / a.values.length;
  const structure = a.edges.reduce((sum, value, i) => sum + Math.abs(value - b.edges[i]), 0) / a.edges.length;
  const ink = Math.min(a.values.reduce((sum, v) => sum + v, 0), b.values.reduce((sum, v) => sum + v, 0));
  return ink > 1600 && difference < 3.6 && structure < 2.8;
}

export function rotateRegion(region: Region): Region {
  return { x: 1 - region.y - region.height, y: region.x, width: region.height, height: region.width };
}

export function rotateCorners([a, b, c, d]: Corners): Corners {
  return [d, a, b, c].map(p => ({ x: 1 - p.y, y: p.x })) as Corners;
}
