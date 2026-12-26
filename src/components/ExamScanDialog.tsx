import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ArrowDown, ArrowUp, Camera, ChevronLeft, ChevronRight, Crop, Download, ImagePlus, MoreHorizontal, RotateCw, ScanLine, Share2, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  applyAdjustments, canvasBlob, fingerprint, FULL_CORNERS,
  photoCanvas, rotateCorners, rotateRegion, similar, straighten, validCorners, WHOLE,
  type Adjustments, type Corners, type Fingerprint, type PageAspect, type Region, type Rotation,
} from '../utils/examScan';
import { detectPaperCorners, detectTextTilt, enhanceDocument, straightenWithoutCrop, type ScanTone } from '../utils/scanEnhance';
import { ScanBurstCamera } from './ScanBurstCamera';
import { estimatePageWarp, flattenDocument, hasPageWarp, NO_WARP, type PageWarp } from '../utils/scanDewarp';

type ScanPage = {
  id: number;
  file: File;
  key: string;
  rotation: Rotation;
  region: Region;
  corners: Corners;
  cropSource: 'auto' | 'manual' | 'full';
  tone: ScanTone;
  tilt: number;
  warp: PageWarp;
  aspect: PageAspect;
  adjustments: Adjustments;
  number: string;
  print: Fingerprint;
  reviewed?: boolean;
  thumbnail: Blob;
};
type PageSource = Pick<ScanPage, 'file' | 'key' | 'rotation' | 'region'>;
type Status = { error?: boolean; text: string };
type PreviewMode = 'preview' | 'crop' | 'original';
type PreviewFrame = { mode: PreviewMode; blob: Blob; width: number; height: number; landscape: boolean };
const PREVIEW_EDGE = 975;
const CLEAN_ADJUSTMENTS = { light: 0, contrast: 0, sharpness: 16 };
const TONES: Array<[ScanTone, string]> = [['color', 'Sihirli renk'], ['gray', 'Gri'], ['mono', 'Siyah-beyaz'], ['original', 'Orijinal']];
const PREVIEW_CACHE_SIZE = 10;

const button = 'inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-center text-xs font-semibold leading-tight text-slate-700 hover:bg-slate-50 disabled:opacity-40';
const iconButton = button + ' px-2.5';
const primary = 'inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-center text-xs font-semibold leading-tight text-white hover:bg-blue-800 disabled:opacity-40';
const atNextPaint = () => new Promise<void>(resolve => window.setTimeout(resolve, 0));

function useBlobUrl(blob: Blob | null) {
  const [entry, setEntry] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setEntry({ blob, url });
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return entry?.blob === blob ? entry?.url : undefined;
}

function Thumbnail({ page }: { page: ScanPage }) {
  const url = useBlobUrl(page.thumbnail);
  return <img src={url} alt="" className="h-14 w-11 shrink-0 rounded bg-white object-contain" />;
}

async function imageKey(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  let first = 2166136261, second = 0;
  for (const byte of bytes) {
    first = Math.imul(first ^ byte, 16777619);
    second = Math.imul(second, 31) + byte | 0;
  }
  return [bytes.length, first, second].join('-');
}

const isUncropped = (corners: Corners) => corners.every((point, i) =>
  point.x === FULL_CORNERS[i].x && point.y === FULL_CORNERS[i].y);

async function renderPage(page: ScanPage, edge: number, adjust = true, flatten = true) {
  const original = await photoCanvas(page.file, page.rotation, page.region, edge);
  let result = original;
  try {
    if (!isUncropped(page.corners)) result = straighten(original, page.corners, page.aspect);
    else if (page.tilt) result = straightenWithoutCrop(original, page.tilt);
    if (flatten && hasPageWarp(page.warp)) {
      const old = result;
      result = flattenDocument(old, page.warp);
      if (old !== original) old.width = old.height = 1;
    }
    if (adjust) {
      enhanceDocument(result, page.tone);
      applyAdjustments(result, page.adjustments);
    }
    return result;
  } catch (error) {
    result.width = result.height = 1;
    throw error;
  } finally {
    if (result !== original) original.width = original.height = 1;
  }
}

const cornerNames = ['Sol üst', 'Sağ üst', 'Sağ alt', 'Sol alt'];
const hasManualCrop = (page: ScanPage) => page.aspect === 'a4' ||
  page.corners.some((point, index) => point.x !== FULL_CORNERS[index].x || point.y !== FULL_CORNERS[index].y);

function CropPreview({ mode, page, cache, onChange, onAspect, onPage }: { mode: PreviewMode; page: ScanPage; cache: Map<string, PreviewFrame>; onChange: (corners: Corners) => void; onAspect: (aspect: PageAspect) => void; onPage: (delta: -1 | 1) => void }) {
  const [cornerFocus, setCornerFocus] = useState<number | null>(null);
  const [image, setImage] = useState<PreviewFrame | null>(null);
  const [previewError, setPreviewError] = useState('');
  const url = useBlobUrl(image?.mode === mode ? image.blob : null);
  const { id, file, rotation, region } = page;
  const previewCorners = mode === 'preview' ? page.corners : null;
  const previewWarp = mode === 'preview' ? page.warp : NO_WARP;
  const previewTilt = mode === 'preview' ? page.tilt : 0;
  const previewTone = mode === 'preview' ? page.tone : 'original';
  const previewAdjustments = mode === 'preview' ? page.adjustments : null;
  const frame = useRef<HTMLDivElement>(null);
  const grab = useRef<{ x: number; y: number; pointer: number } | undefined>(undefined);
  const swipe = useRef<{ x: number; y: number; pointer: number } | undefined>(undefined);
  const aspect = mode === 'preview' ? page.aspect : 'estimate';
  const rasterRatio = image ? image.width / image.height : 1;
  const magnified = cornerFocus !== null ? page.corners[cornerFocus] : null;
  useEffect(() => {
    const key = JSON.stringify([id, mode, rotation, region, previewCorners, aspect, previewAdjustments, previewTone, previewTilt, previewWarp]);
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      setImage(hit);
      setPreviewError('');
      return;
    }
    const remember = (frame: PreviewFrame) => {
      cache.set(key, frame);
      if (cache.size > PREVIEW_CACHE_SIZE) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      setImage(frame);
      setPreviewError('');
    };
    let current = true;
    const timer = window.setTimeout(async () => {
      let original: HTMLCanvasElement | undefined;
      let canvas: HTMLCanvasElement | undefined;
      try {
        original = await photoCanvas(file, rotation, region, PREVIEW_EDGE);
        if (!current) return;
        canvas = previewCorners && !isUncropped(previewCorners) ? straighten(original, previewCorners, aspect)
          : previewTilt ? straightenWithoutCrop(original, previewTilt) : original;
        if (hasPageWarp(previewWarp)) {
          const old = canvas;
          canvas = flattenDocument(old, previewWarp);
          if (old !== original) old.width = old.height = 1;
        }
        if (mode === 'preview') enhanceDocument(canvas, previewTone);
        if (previewAdjustments) applyAdjustments(canvas, previewAdjustments);
        const { width, height } = canvas;
        const blob = await canvasBlob(canvas, .92);
        if (current) remember({ mode, blob, width, height, landscape: width > height });
      } catch (error) {
        if (current) {
          setImage(null);
          setPreviewError(error instanceof Error ? error.message : 'Önizleme hazırlanamadı.');
        }
      } finally {
        if (canvas) canvas.width = canvas.height = 1;
        if (original) original.width = original.height = 1;
      }
    }, mode === 'preview' ? 45 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [mode, id, cache, file, rotation, region, previewCorners, previewAdjustments, aspect, previewTone, previewTilt, previewWarp]);

  function move(index: number, x: number, y: number) {
    const corners = page.corners.map((point, i) => i === index
      ? { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) } : point) as Corners;
    if (validCorners(corners)) onChange(corners);
  }

  function startCorner(index: number, event: PointerEvent<HTMLButtonElement>) {
    const bounds = frame.current?.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = page.corners[index];
    grab.current = { x: event.clientX - (bounds.left + point.x * bounds.width), y: event.clientY - (bounds.top + point.y * bounds.height), pointer: event.pointerId };
  }

  function onPointer(index: number, event: PointerEvent<HTMLButtonElement>) {
    const offset = grab.current;
    if (!offset || offset.pointer !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const bounds = frame.current?.getBoundingClientRect();
    if (bounds?.width && bounds.height) move(index, (event.clientX - bounds.left - offset.x) / bounds.width,
      (event.clientY - bounds.top - offset.y) / bounds.height);
  }

  function onKey(index: number, event: KeyboardEvent<HTMLButtonElement>) {
    const delta = event.shiftKey ? .04 : .01;
    const offsets: Record<string, [number, number]> = {
      ArrowLeft: [-delta, 0], ArrowRight: [delta, 0], ArrowUp: [0, -delta], ArrowDown: [0, delta],
    };
    if (!offsets[event.key]) return;
    event.preventDefault();
    const [dx, dy] = offsets[event.key];
    move(index, page.corners[index].x + dx, page.corners[index].y + dy);
  }

  return <>
    {mode === 'crop' && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
      <button type="button" className={button} onClick={() => onAspect(page.aspect === 'a4' ? 'estimate' : 'a4')} aria-pressed={page.aspect === 'a4'}>A4 oranıyla düzelt</button>
    </div>}
    <div className={'flex min-h-44 justify-center rounded-xl bg-slate-200 ' + (mode === 'crop' ? 'p-6' : 'p-3 sm:p-4')}>
      {url ? mode !== 'crop' ? <div aria-label={image?.landscape ? 'Yatay A4' : 'Dikey A4'}
        className="relative w-full self-center overflow-hidden bg-white shadow-sm [touch-action:pan-y]"
        style={{ maxWidth: image?.landscape ? '77dvh' : '39dvh', aspectRatio: image?.landscape ? '297 / 210' : '210 / 297' }}
        onPointerDown={event => {
          if (event.pointerType !== 'touch') return;
          swipe.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerCancel={() => { swipe.current = undefined; }}
        onPointerUp={event => {
          const start = swipe.current;
          swipe.current = undefined;
          if (!start || start.pointer !== event.pointerId) return;
          const dx = event.clientX - start.x, dy = event.clientY - start.y;
          if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.45) onPage(dx < 0 ? 1 : -1);
        }}>
        <div className="pointer-events-none absolute inset-[2%] grid place-items-center">
          <img src={url} alt={mode === 'original' ? 'Orijinal fotoğraf' : 'PDF sayfasının tam önizlemesi'} draggable={false} className="size-full object-contain" />
        </div>
      </div> : <div ref={frame} className="relative w-full min-w-0 self-center" data-crop-frame
        style={{ maxWidth: (rasterRatio * 54) + 'dvh', aspectRatio: rasterRatio }}>
        <img src={url} alt="Kırpılacak fotoğraf" draggable={false}
          className="pointer-events-none absolute inset-0 block size-full select-none" />
        {mode === 'crop' && <>
          {magnified && <div aria-hidden="true" className="pointer-events-none absolute z-10 size-20 overflow-hidden rounded-full border-2 border-white bg-slate-900 shadow-md"
            style={{ top: magnified.y <= .4 ? 'auto' : 6, bottom: magnified.y <= .4 ? 6 : 'auto', right: 6 }}>
            <img alt="" src={url} className="absolute max-w-none" style={{ width: 280 * Math.max(1, rasterRatio),
              height: 280 * Math.max(1, 1 / rasterRatio), left: 40 - magnified.x * 280 * Math.max(1, rasterRatio),
              top: 40 - magnified.y * 280 * Math.max(1, 1 / rasterRatio) }} />
            <span className="absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-blue-600 bg-white/50" />
          </div>}
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polygon points={page.corners.map(p => `${p.x * 100},${p.y * 100}`).join(' ')}
              fill="rgba(37,99,235,.08)" stroke="#1760df" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          {page.corners.map((point, index) => <button key={index} type="button" aria-label={cornerNames[index] + ' kırpma köşesi'}
            onKeyDown={event => onKey(index, event)}
            onFocus={() => setCornerFocus(index)} onBlur={() => setCornerFocus(null)}
            onPointerDown={event => { setCornerFocus(index); startCorner(index, event); }}
            onPointerMove={event => onPointer(index, event)}
            onLostPointerCapture={() => { grab.current = undefined; setCornerFocus(null); }}
            className="absolute grid size-11 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-blue-700"
            style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}>
            <span aria-hidden="true" className="pointer-events-none size-3.5 rounded-full border-2 border-white bg-blue-700 shadow-[0_0_0_1px_#1d4ed8]" />
          </button>)}
        </>}
      </div> : <p role={previewError ? 'alert' : 'status'} className="self-center text-sm text-slate-600">{previewError || 'Önizleme hazırlanıyor…'}</p>}
    </div>
    {mode === 'crop' && <p className="text-xs font-medium text-blue-800">{hasManualCrop(page) ?
      (page.cropSource === 'auto' ? 'Köşeler otomatik bulundu.' : 'Elle yapılan düzeltme korunuyor.') : 'Noktaları kâğıdın köşelerine sürükle.'}</p>}
  </>;
}

export function ExamScanDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const rail = useRef<HTMLOListElement>(null);
  const revealImported = useRef(false);
  const previewCache = useRef(new Map<string, PreviewFrame>());
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const next = useRef(1);
  const operation = useRef(false);
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [activeId, setActiveId] = useState<number>();
  const [name, setName] = useState('Deneme kitapçığı');
  const [compact, setCompact] = useState(false);
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState<Status>();
  const [confirmClear, setConfirmClear] = useState(false);
  const [burst, setBurst] = useState(false);
  const [showWarp, setShowWarp] = useState(false);
  const [view, setView] = useState<PreviewMode>('preview');
  const [panel, setPanel] = useState<'adjust' | 'more'>();
  const [searchable, setSearchable] = useState(false);
  const [shareFile, setShareFile] = useState<File>();
  const [textPreview, setTextPreview] = useState<{ page: number; body: string } | null>(null);
  const active = pages.find(p => p.id === activeId) ?? pages[0];
  const activeIndex = active ? pages.indexOf(active) : -1;
  function selectPage(id: number) {
    setActiveId(id);
    dialog.current?.scrollTo({ top: 0, behavior: 'auto' });
  }
  function changePage(delta: -1 | 1) {
    if (operation.current) return;
    const target = pages[activeIndex + delta];
    if (target) selectPage(target.id);
  }

  useEffect(() => {
    if (!open || !active?.id || !revealImported.current) return;
    const frame = window.requestAnimationFrame(() => {
      revealImported.current = false;
      dialog.current?.scrollTo({ top: 0, behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, pages.length, active?.id]);

  useEffect(() => {
    const strip = rail.current;
    const selected = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !selected) return;
    const parent = strip.getBoundingClientRect(), child = selected.getBoundingClientRect();
    if (child.left < parent.left + 6 || child.right > parent.right - 6) {
      strip.scrollLeft += child.left + child.width / 2 - (parent.left + parent.width / 2);
    }
  }, [active?.id, activeIndex, pages.length]);

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open) {
      if (dialog.current?.open) dialog.current.close();
      setConfirmClear(false);
      setBurst(false);
      setShowWarp(false);
      setView('preview');
      setPanel(undefined);
      setTextPreview(null);
    }
  }, [open]);

  const duplicates = useMemo(() => {
    const repeats = new Set<number>();
    for (let index = 0; index < pages.length; index++) {
      const page = pages[index];
      if (!page.reviewed && pages.slice(0, index).some(earlier => similar(page.print, earlier.print))) repeats.add(page.id);
    }
    return repeats;
  }, [pages]);
  const repeatedNumbers = pages.some((page, index) => page.number &&
    pages.slice(0, index).some(earlier => page.number === earlier.number));

  async function run(label: string, task: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(label);
    setStatus(undefined);
    try {
      await atNextPaint();
      await task();
    } catch (error) {
      setStatus({ error: true, text: error instanceof Error ? error.message : 'İşlem tamamlanamadı.' });
    } finally {
      operation.current = false;
      setBusy('');
    }
  }

  async function newPage(source: PageSource, canvas: HTMLCanvasElement): Promise<ScanPage> {
    const print = fingerprint(canvas);
    const detected = detectPaperCorners(canvas);
    const tilt = detected ? 0 : detectTextTilt(canvas);
    const thumbnail = await canvasBlob(canvas, .78);
    return { ...source, id: next.current++, corners: detected ?? FULL_CORNERS, cropSource: detected ? 'auto' : 'full',
      tilt, warp: NO_WARP, tone: 'color', aspect: 'estimate', print, number: '', thumbnail, reviewed: false, adjustments: CLEAN_ADJUSTMENTS };
  }

  function importFiles(files: File[]) {
    if (!files.length) return;
    void run('Fotoğraflar işleniyor…', async () => {
      const collator = new Intl.Collator('tr', { numeric: true });
      const selection = [...files].sort((a, b) => collator.compare(a.name, b.name));
      const seen = new Set(pages.map(page => page.key));
      let added = 0;
      let autoAligned = 0;
      let exactMatches = 0;
      const failed: string[] = [];
      for (const [index, file] of selection.entries()) {
        setBusy(`Fotoğraflar işleniyor · ${index + 1}/${selection.length}`);
        let thumb: HTMLCanvasElement | undefined;
        try {
          const [key, low] = await Promise.all([
            imageKey(file),
            photoCanvas(file, 0, WHOLE, 320).then(canvas => (thumb = canvas)),
          ]);
          if (seen.has(key)) {
            exactMatches++;
            continue;
          }
          const ready = await newPage({ file, key, rotation: 0, region: WHOLE }, low);
          if (added === 0) {
            revealImported.current = true;
            if (!active) setActiveId(ready.id);
          }
          seen.add(key);
          added++;
          if (ready.cropSource === 'auto') autoAligned++;
          setPages(current => [...current, ready]);
          await atNextPaint();
        } catch {
          failed.push(file.name);
        } finally {
          if (thumb) thumb.width = thumb.height = 1;
        }
      }
      const messages = [`${added} sayfa eklendi.`];
      if (autoAligned) messages.push(`${autoAligned} sayfanın köşeleri otomatik hizalandı.`);
      if (exactMatches) messages.push(`${exactMatches} aynı fotoğraf bir kez kullanıldı.`);
      if (failed.length) messages.push(`Açılamayan dosyalar: ${failed.join(', ')}. JPEG, PNG veya WebP deneyin.`);
      setStatus({ text: messages.join(' '), error: failed.length > 0 });
    });
  }

  useEffect(() => setShareFile(undefined), [pages, name, compact, searchable]);

  async function share(file: File) {
    try {
      await navigator.share({ files: [file], title: file.name });
      setShareFile(undefined);
    } catch (error) {
      const reason = (error as Error).name;
      if (reason === 'AbortError') return;
      // A long PDF build can use up the tap that permits sharing; ask for one more.
      if (reason === 'NotAllowedError') setShareFile(file);
      else throw error;
    }
  }

  function update(id: number, fields: Partial<ScanPage>) {
    if (Object.keys(fields).some(key => !['number', 'reviewed'].includes(key))) {
      setTextPreview(current => current?.page === id ? null : current);
    }
    setPages(current => current.map(page => page.id === id ? { ...page, ...fields } : page));
  }

  function move(id: number, step: -1 | 1) {
    setPages(current => {
      const index = current.findIndex(page => page.id === id);
      const target = index + step;
      if (target < 0 || target >= current.length) return current;
      const order = [...current];
      [order[index], order[target]] = [order[target], order[index]];
      return order;
    });
  }

  function sortByNumber(items: ScanPage[]) {
    const numbered = items.filter(page => page.number).sort((a, b) => Number(a.number) - Number(b.number));
    let index = 0;
    return items.map(page => page.number ? numbered[index++] : page);
  }

  function readNumbers() {
    void run('Sayfa numaraları okunuyor…', async () => {
      const targets = pages.filter(page => !page.number);
      const numbers = new Map<number, number>();
      if (targets.length) {
        const { readPageNumbers } = await import('../utils/scanPageNumbers');
        await readPageNumbers(targets.length, index => renderPage(targets[index], 1500, false), (index, number) => {
          if (number !== null) numbers.set(targets[index].id, number);
          setBusy(`Sayfa numaraları okunuyor · ${index + 1}/${targets.length}`);
        });
      }
      const updated = pages.map(page => numbers.has(page.id) ? { ...page, number: String(numbers.get(page.id)) } : page);
      const frequencies = new Map<string, number>();
      for (const page of updated) {
        if (page.number) frequencies.set(page.number, (frequencies.get(page.number) ?? 0) + 1);
      }
      const safe = updated.map(page => numbers.has(page.id) && (frequencies.get(page.number) ?? 0) > 1
        ? { ...page, number: '' } : page);
      setPages(sortByNumber(safe));
      const missing = safe.filter(page => !page.number).length;
      const read = safe.filter(page => page.number && numbers.has(page.id)).length;
      setStatus({ text: missing
        ? `${read} numara okundu. Numarası okunamayan ${missing} sayfayı elle numaralandırabilir veya oklarla taşıyabilirsiniz.`
        : 'Sayfalar kitapçık numarasına göre sıralandı. Önizlemeden sırayı kontrol edin.' });
    });
  }

  function rotate(page: ScanPage) {
    void run('Sayfa döndürülüyor…', async () => {
      const rotation = ((page.rotation + 90) % 360) as Rotation;
      const region = rotateRegion(page.region);
      const corners = rotateCorners(page.corners);
      const corrected = await renderPage({ ...page, rotation, region, corners }, 320, false);
      const print = fingerprint(corrected);
      const thumbnail = await canvasBlob(corrected, .78);
      corrected.width = corrected.height = 1;
      update(page.id, { rotation, region, corners, warp: NO_WARP, print, thumbnail });
    });
  }

  function restoreFullPhoto(page: ScanPage) {
    update(page.id, { corners: FULL_CORNERS, aspect: 'estimate', cropSource: 'full', tilt: 0, warp: NO_WARP });
  }
  function redetect(page: ScanPage) {
    void run('Sayfa kenarları aranıyor…', async () => {
      const sample = await photoCanvas(page.file, page.rotation, page.region, 440);
      try {
        const corners = detectPaperCorners(sample);
        if (!corners) {
          const tilt = !hasManualCrop(page) ? detectTextTilt(sample) : 0;
          if (tilt) {
            update(page.id, { tilt });
            setStatus({ text: 'Köşeler tam görünmüyor; eğiklik kırpmadan düzeltildi.' });
            return;
          }
          setStatus({ text: 'Dört köşe güvenle bulunamadı. Mevcut kırpma değişmedi; köşeleri elle seçebilirsin.' });
          return;
        }
        update(page.id, { corners, cropSource: 'auto', aspect: 'estimate', tilt: 0, warp: NO_WARP });
        setStatus({ text: 'Bu sayfanın köşeleri otomatik hizalandı.' });
      } finally { sample.width = sample.height = 1; }
    });
  }

  function detectWarp(page: ScanPage) {
    void run('Sayfanın kıvrımı ölçülüyor…', async () => {
      const canvas = await renderPage(page, 540, false, false);
      try {
        const mesh = estimatePageWarp(canvas);
        if (!mesh) {
          setStatus({ text: 'Yeterli hizalama çizgisi bulunamadı; görüntü değişmedi. İstersen kıvrımı elle düzelt.' });
          return;
        }
        update(page.id, { warp: { ...NO_WARP, mesh } });
        setStatus({ text: 'Kıvrım düzeltmesi uygulandı. Sonucu önizlemede kontrol edebilirsin.' });
      } finally { canvas.width = canvas.height = 1; }
    });
  }

  function downloadFile(file: Blob, title: string, extension: string) {
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\.(pdf|txt)$/i, '') + '.' + extension;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  function readText(page: ScanPage) {
    void run('Türkçe metin okuyucu hazırlanıyor…', async () => {
      setTextPreview(null);
      const { withScanTextReader, recognizeScan } = await import('../utils/scanText');
      const canvas = await renderPage(page, 2450);
      try {
        const result = await withScanTextReader(worker => {
          setBusy('Seçili sayfanın metni okunuyor…');
          return recognizeScan(worker, canvas);
        });
        setTextPreview({ page: page.id, body: result.text });
        setStatus({ text: result.text ? 'Sayfanın metni hazır.' : 'Bu sayfada okunabilir metin bulunamadı.' });
      } finally { canvas.width = canvas.height = 1; }
    });
  }

  function download(sharing = false) {
    void run(searchable ? 'Türkçe metin okuyucu hazırlanıyor…' : 'PDF hazırlanıyor…', async () => {
      if (!pages.length) return;
      if (repeatedNumbers) throw new Error('Aynı kitapçık numarasına sahip sayfaları kaldırın veya numaralarını düzeltin.');
      if (duplicates.size) throw new Error('İşaretli tekrarları kaldırın veya farklı sayfa olarak onaylayın.');
      const { createScanPdf } = await import('../utils/scanPdf');
      const title = name.trim() || 'Deneme kitapçığı';
      const create = (readLayer?: (image: Blob, index: number) => Promise<Uint8Array | undefined>) =>
        createScanPdf(pages.length, title, async index => {
          const canvas = await renderPage(pages[index], compact ? 1750 : 3200);
          try { return await canvasBlob(canvas, compact ? .82 : .94); }
          finally { canvas.width = canvas.height = 1; }
        }, finished => setBusy(`PDF hazırlanıyor · ${finished}/${pages.length}`), readLayer);
      let blanks = 0;
      const file = searchable ? await (async () => {
        const { withScanTextReader, recognizeScan } = await import('../utils/scanText');
        return withScanTextReader(worker => create(async (image, i) => {
          setBusy(`Türkçe OCR · ${i + 1}/${pages.length}`);
          const result = await recognizeScan(worker, image, true);
          if (!result.text || !result.pdf) { blanks++; return undefined; }
          return result.pdf;
        }));
      })() : await create();
      const base = searchable ? title.replace(/\.pdf$/i, '') + ' - aranabilir' : title;
      if (sharing) {
        const named = new File([file], base.replace(/[<>:"/\\|?*]/g, '_').replace(/\.pdf$/i, '') + '.pdf', { type: 'application/pdf' });
        if (navigator.canShare?.({ files: [named] })) {
          setStatus({ text: 'PDF hazır.' });
          await share(named);
          return;
        }
      }
      downloadFile(file, base, 'pdf');
      setStatus({ text: searchable
        ? (blanks ? `PDF indirildi. ${blanks} sayfada metin okunamadı; görseller korundu.` : `${pages.length} sayfalık aranabilir PDF hazır.`)
        : `${pages.length} sayfalık PDF hazır. İndirme başlatıldı.` });
    });
  }

  const blocked = !!busy || !pages.length || repeatedNumbers || duplicates.size > 0;
  const tool = 'flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40';
  const toolOn = tool + ' bg-blue-50 !text-blue-800';
  const addTile = 'grid h-[4.75rem] w-14 shrink-0 place-content-center justify-items-center gap-1 rounded-lg border border-dashed border-blue-300 text-[11px] font-semibold text-blue-800';
  const openCamera = () => { setPanel(undefined); setBurst(true); };

  return (
    <dialog ref={dialog} aria-labelledby="exam-scan-title" onCancel={event => {
      event.preventDefault();
      if (burst) return;
      if (!operation.current) onClose();
    }} onKeyDown={event => {
      if (!(event.target instanceof HTMLElement) || event.target.closest('input, select, textarea, [data-crop-frame]')) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        changePage(event.key === 'ArrowLeft' ? -1 : 1);
      }
    }} className="m-auto h-[100dvh] max-h-[100dvh] w-screen max-w-none overflow-auto border-0 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/55 sm:h-auto sm:max-h-[94dvh] sm:w-[min(96vw,48rem)] sm:rounded-2xl">
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={event => {
        importFiles(Array.from(event.currentTarget.files ?? []));
        event.currentTarget.value = '';
      }} />
      <input ref={gallery} type="file" accept="image/*" multiple className="hidden" onChange={event => {
        importFiles(Array.from(event.currentTarget.files ?? []));
        event.currentTarget.value = '';
      }} />
      {burst && open && <ScanBurstCamera onDone={files => { setBurst(false); importFiles(files); }}
        onFallback={files => { setBurst(false); if (files.length) importFiles(files); else camera.current?.click(); }} />}
      <div className="flex min-h-full flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-2 py-1">
          <button type="button" aria-label="Taramayı kapat" disabled={!!busy} className={iconButton + ' w-11 !border-0'} onClick={onClose}><X className="size-5" /></button>
          <h2 id="exam-scan-title" className="flex items-center gap-1.5 text-sm font-extrabold"><ScanLine className="size-4 text-blue-700" /> Belge tara</h2>
          {active ? <div className="flex items-center" aria-label="Sayfa gezinme">
            <button type="button" className={iconButton + ' !border-0'} disabled={!!busy || activeIndex <= 0} aria-label="Önceki PDF sayfası" onClick={() => changePage(-1)}><ChevronLeft className="size-5" /></button>
            <p aria-live="polite" className="text-xs font-bold">{activeIndex + 1}/{pages.length}</p>
            <button type="button" className={iconButton + ' !border-0'} disabled={!!busy || activeIndex >= pages.length - 1} aria-label="Sonraki PDF sayfası" onClick={() => changePage(1)}><ChevronRight className="size-5" /></button>
          </div> : <span className="w-11" />}
        </header>

        <div className="flex-1 space-y-2 p-3">
          {busy && <p role="status" className="rounded-lg bg-blue-50 p-2 text-xs text-blue-800">{busy}</p>}
          {status && <p role={status.error ? 'alert' : 'status'} className={`rounded-lg p-2 text-xs ${status.error ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-700'}`}>{status.text}</p>}
          {!active ? <div className="grid min-h-[60dvh] content-center justify-items-center gap-3 text-center sm:min-h-80">
            <button type="button" disabled={!!busy} onClick={openCamera} className={primary + ' size-28 flex-col !rounded-full !text-sm'}><Camera className="size-8" /> Tara</button>
            <button type="button" disabled={!!busy} onClick={() => gallery.current?.click()} className={button}><ImagePlus className="size-4" /> Galeriden seç</button>
            <p className="text-xs text-slate-500">Fotoğraflar cihazında işlenir.</p>
          </div> : <>
            {open && <section aria-label="Seçili PDF sayfasının önizlemesi">
              <fieldset disabled={!!busy} className="space-y-2">
                <CropPreview key={active.id} mode={view} page={active} cache={previewCache.current} onChange={corners => update(active.id, { corners, cropSource: 'manual', tilt: 0, warp: NO_WARP })}
                  onAspect={aspect => update(active.id, { aspect, cropSource: 'manual', warp: NO_WARP })} onPage={changePage} />
                {view === 'crop' && <div className="grid grid-cols-3 gap-2">
                  <button type="button" className={button} onClick={() => redetect(active)}>Otomatik bul</button>
                  <button type="button" className={button} onClick={() => restoreFullPhoto(active)}>Tam fotoğraf</button>
                  <button type="button" className={primary} onClick={() => setView('preview')}>Tamam</button>
                </div>}
              </fieldset>
            </section>}
            <ol ref={rail} aria-label="Yatay sayfa şeridi" className="relative flex gap-2 overflow-x-auto overscroll-x-contain py-1">
              {pages.map((page, index) => <li key={page.id} className="shrink-0">
                <button type="button" disabled={!!busy} onClick={() => selectPage(page.id)}
                  aria-current={active.id === page.id ? 'page' : undefined}
                  aria-label={`PDF sayfası ${index + 1}${page.number ? ', kitapçık ' + page.number : ''}${duplicates.has(page.id) ? ', olası tekrar' : ''}`}
                  className={`grid w-14 justify-items-center rounded-lg border-2 p-0.5 text-[11px] font-semibold ${active.id === page.id ? 'border-blue-700 bg-blue-50 text-blue-900' : 'border-transparent bg-slate-50 text-slate-600'}`}>
                  <Thumbnail page={page} />
                  <span>{index + 1}{duplicates.has(page.id) ? ' · !' : ''}</span>
                </button>
              </li>)}
              <li className="shrink-0"><button type="button" disabled={!!busy} className={addTile} onClick={openCamera}><Camera className="size-4" /> Tara</button></li>
              <li className="shrink-0"><button type="button" disabled={!!busy} className={addTile} onClick={() => gallery.current?.click()}><ImagePlus className="size-4" /> Galeri</button></li>
            </ol>
            {repeatedNumbers && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-950">Aynı kitapçık numarası birden fazla sayfada var. “Diğer” bölümünden düzelt.</p>}
            {duplicates.size > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-950">
              <span className="mr-auto">{duplicates.size} olası tekrar</span>
              <button type="button" className={button} disabled={!!busy} onClick={() => {
                setPages(pages.filter(page => !duplicates.has(page.id)));
                setStatus({ text: `${duplicates.size} işaretli sayfa kaldırıldı.` });
              }}>Kaldır</button>
              {duplicates.has(active.id) && <button type="button" className={button} disabled={!!busy} onClick={() => update(active.id, { reviewed: true })}>Farklı sayfa</button>}
            </div>}
            <fieldset disabled={!!busy} className="space-y-2">
              <div role="group" aria-label="Belge filtresi" className="grid grid-cols-4 gap-1.5">
                {TONES.map(([tone, label]) => <button key={tone} type="button" aria-pressed={active.tone === tone}
                  className={(active.tone === tone ? primary : button) + ' !px-1'} onClick={() => update(active.id, {
                    tone, adjustments: tone === 'original' ? { light: 0, contrast: 0, sharpness: 0 } : CLEAN_ADJUSTMENTS,
                  })}>{label}</button>)}
              </div>
              <div role="group" aria-label="Sayfa araçları" className="grid grid-cols-5 gap-1">
                <button type="button" className={view === 'crop' ? toolOn : tool} aria-pressed={view === 'crop'} onClick={() => { setPanel(undefined); setView(view === 'crop' ? 'preview' : 'crop'); }}><Crop className="size-5" /> Kırp</button>
                <button type="button" className={tool} onClick={() => rotate(active)}><RotateCw className="size-5" /> Döndür</button>
                <button type="button" className={panel === 'adjust' ? toolOn : tool} aria-expanded={panel === 'adjust'} onClick={() => setPanel(panel === 'adjust' ? undefined : 'adjust')}><SlidersHorizontal className="size-5" /> Ayar</button>
                <button type="button" className={panel === 'more' ? toolOn : tool} aria-expanded={panel === 'more'} onClick={() => setPanel(panel === 'more' ? undefined : 'more')}><MoreHorizontal className="size-5" /> Diğer</button>
                <button type="button" className={tool + ' !text-red-700'} aria-label={`${activeIndex + 1}. sayfayı kaldır`} onClick={() => {
                  if (pages.length === 1) setConfirmClear(false);
                  setActiveId(pages[activeIndex + 1]?.id ?? pages[activeIndex - 1]?.id);
                  setPages(current => current.filter(item => item.id !== active.id));
                }}><Trash2 className="size-5" /> Sil</button>
              </div>
              {panel === 'adjust' && <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                {([['light', 'Işık'], ['contrast', 'Kontrast'], ['sharpness', 'Netlik']] as const).map(([key, label]) =>
                  <label key={key} className="grid grid-cols-[5rem_1fr_2rem] items-center gap-2 text-xs font-medium">
                    {label}<input type="range" min={0} max={100} value={active.adjustments[key]} onChange={event => update(active.id, {
                      adjustments: { ...active.adjustments, [key]: Number(event.target.value) },
                    })} /><span>{active.adjustments[key]}</span>
                  </label>)}
                {isUncropped(active.corners) && <label className="grid grid-cols-[5rem_1fr_2rem] items-center gap-2 text-xs font-medium">
                  Eğiklik<input type="range" min={-10} max={10} step={.2} value={active.tilt}
                    onChange={event => update(active.id, { tilt: Number(event.target.value), warp: NO_WARP })} /><span>{active.tilt.toLocaleString('tr-TR')}°</span>
                </label>}
                <button type="button" className={button + ' w-full'} onClick={() => {
                  setPages(current => current.map(page => ({ ...page, adjustments: active.adjustments, tone: active.tone })));
                  setTextPreview(null);
                  setStatus({ text: 'Görüntü ayarları tüm sayfalara uygulandı.' });
                }}>Tüm sayfalara uygula</button>
              </div>}
              {panel === 'more' && <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={button} disabled={activeIndex <= 0} onClick={() => move(active.id, -1)}><ArrowUp className="size-3" /> Öne al</button>
                  <button type="button" className={button} disabled={activeIndex >= pages.length - 1} onClick={() => move(active.id, 1)}><ArrowDown className="size-3" /> Arkaya al</button>
                  <button type="button" className={button} onClick={() => readText(active)}>Metni oku (OCR)</button>
                  <button type="button" className={button} aria-pressed={view === 'original'} onClick={() => setView(view === 'original' ? 'preview' : 'original')}>Ham fotoğraf</button>
                  <button type="button" className={button} aria-expanded={showWarp} onClick={() => setShowWarp(!showWarp)}>Kıvrım düzeltme</button>
                  <button type="button" className={button + ' !border-red-200 !text-red-700'} aria-expanded={confirmClear} onClick={() => setConfirmClear(value => !value)}>Tümünü temizle</button>
                  <button type="button" className={button} onClick={readNumbers}>Numaraları oku, sırala</button>
                  <button type="button" className={button} disabled={!pages.some(page => page.number)} onClick={() => setPages(sortByNumber(pages))}>Numaraya göre sırala</button>
                </div>
                <label className="flex items-center justify-between gap-2 text-xs font-semibold">Kitapçık numarası
                  <input type="text" inputMode="numeric" maxLength={3} className="min-h-11 w-24 rounded-lg border border-slate-200 px-2 text-center"
                    value={active.number} placeholder="Örn. 12" onChange={event => update(active.id, {
                      number: event.target.value.replace(/\D/g, '').replace(/^0+/, ''),
                    })} />
                </label>
                {confirmClear && <div role="group" aria-label="Tüm fotoğrafları temizleme onayı" className="space-y-2 rounded-lg bg-red-50 p-2 text-xs text-red-950">
                  <p>{pages.length} sayfa taslaktan kaldırılacak. Galerin ve indirdiğin PDF’ler silinmez.</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className={button} onClick={() => setConfirmClear(false)}>Vazgeç</button>
                    <button type="button" className={primary + ' !bg-red-700'} onClick={() => {
                      if (operation.current) return;
                      previewCache.current.clear();
                      setPages([]);
                      setActiveId(undefined);
                      setConfirmClear(false);
                      setPanel(undefined);
                      setStatus({ text: 'Tüm fotoğraflar PDF taslağından kaldırıldı.' });
                    }}>Evet, temizle</button>
                  </div>
                </div>}
                {showWarp && <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className={primary} onClick={() => detectWarp(active)}>Otomatik düzleştir</button>
                    <button type="button" className={button} onClick={() => update(active.id, { warp: NO_WARP })}>Kıvrımı sıfırla</button>
                  </div>
                  <label className="flex flex-col gap-1 text-xs font-medium">Satır kıvrımı · {active.warp.curve}
                    <input type="range" min={-65} max={65} value={active.warp.curve}
                      onChange={event => update(active.id, { warp: { ...active.warp, curve: Number(event.target.value) } })} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium">Orta kat genişliği · {active.warp.pinch}
                    <input type="range" min={-70} max={70} value={active.warp.pinch}
                      onChange={event => update(active.id, { warp: { ...active.warp, pinch: Number(event.target.value) } })} />
                  </label>
                </div>}
              </div>}
              {textPreview?.page === active.id && <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                <label className="block text-xs font-bold" htmlFor="scan-ocr-text">Sayfadan okunan metin</label>
                <textarea id="scan-ocr-text" className="min-h-28 w-full rounded border border-slate-200 p-2 text-sm" value={textPreview.body} readOnly />
                <button type="button" className={button} disabled={!textPreview.body}
                  onClick={() => downloadFile(new Blob([textPreview.body], { type: 'text/plain;charset=utf-8' }),
                    (name.trim() || 'Deneme kitapçığı') + ' - sayfa ' + (activeIndex + 1), 'txt')}>Metni indir (.txt)</button>
              </div>}
            </fieldset>
          </>}
        </div>
        {active && <div className="sticky bottom-0 z-10 space-y-1.5 border-t border-slate-200 bg-white px-3 py-2">
          <input aria-label="PDF adı" className="min-h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" value={name} disabled={!!busy} onChange={event => setName(event.target.value)} />
          <div className="flex gap-4 text-xs font-medium">
            <label className="flex min-h-8 items-center gap-1.5"><input type="checkbox" checked={compact} disabled={!!busy} onChange={event => setCompact(event.target.checked)} /> Küçük dosya</label>
            <label className="flex min-h-8 items-center gap-1.5"><input type="checkbox" checked={searchable} disabled={!!busy} onChange={event => setSearchable(event.target.checked)} /> Aranabilir (OCR)</label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={button} disabled={blocked} onClick={() => shareFile ? void share(shareFile) : download(true)}><Share2 className="size-4" /> {shareFile ? 'Şimdi paylaş' : 'Paylaş'}</button>
            <button type="button" className={primary} disabled={blocked} onClick={() => download()}><Download className="size-4" /> PDF indir</button>
          </div>
        </div>}
      </div>
    </dialog>
  );
}
