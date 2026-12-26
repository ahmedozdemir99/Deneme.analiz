import { useEffect, useRef, useState } from 'react';
import { Image, X, Zap } from 'lucide-react';
import { canvasBlob, makeCanvas, type Corners } from '../utils/examScan';
import { detectPaperCorners } from '../utils/scanEnhance';

const LIMIT = 50;
const chip = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold disabled:opacity-40';

/** Tiny grey copy of the frame, used to tell whether the page was changed. */
function signature(source: HTMLCanvasElement) {
  const small = makeCanvas(32, 32);
  const ctx = small.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, 32, 32);
  const { data } = ctx.getImageData(0, 0, 32, 32);
  small.width = small.height = 1;
  return Array.from({ length: 1024 }, (_, i) => (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3);
}
const change = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
const drift = (a: Corners, b: Corners) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

export function ScanBurstCamera({ onDone, onFallback }: {
  onDone: (files: File[]) => void;
  onFallback: (files: File[]) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | undefined>(undefined);
  const files = useRef<File[]>([]);
  const live = useRef(false);
  const busy = useRef(false);
  const shot = useRef<number[] | null>(null);
  const [count, setCount] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [auto, setAuto] = useState(true);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [frame, setFrame] = useState<{ corners: Corners | null; width: number; height: number }>({ corners: null, width: 4, height: 3 });
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let active = true;
    live.current = true;
    let held: MediaStream | undefined;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera kullanılamıyor.');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } }, audio: false,
        });
        if (!active || !video.current) { stream.getTracks().forEach(t => t.stop()); return; }
        held = stream;
        track.current = stream.getVideoTracks()[0];
        video.current.srcObject = stream;
        await video.current.play();
        if (!active) return;
        setReady(true);
        const can = track.current?.getCapabilities?.() as { torch?: boolean } | undefined;
        if (can?.torch) setTorch(false);
      } catch {
        held?.getTracks().forEach(t => t.stop());
        if (active) setError(true);
      }
    })();
    return () => { active = false; live.current = false; held?.getTracks().forEach(t => t.stop()); };
  }, []);

  function grab(edge: number) {
    const source = video.current!;
    const scale = Math.min(1, edge / Math.max(source.videoWidth, source.videoHeight));
    const canvas = makeCanvas(source.videoWidth * scale, source.videoHeight * scale);
    canvas.getContext('2d', { willReadFrequently: true })!.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function capture() {
    if (busy.current || !video.current?.videoWidth || files.current.length >= LIMIT) return;
    busy.current = true;
    const canvas = grab(3200);
    try {
      shot.current = signature(canvas);
      const blob = await canvasBlob(canvas, .96);
      if (!live.current) return;
      files.current.push(new File([blob], `Tarama-${String(files.current.length + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' }));
      setCount(files.current.length);
      setFlash(true);
      window.setTimeout(() => { if (live.current) setFlash(false); }, 160);
      navigator.vibrate?.(40);
    } catch { if (live.current) setError(true); }
    finally {
      canvas.width = canvas.height = 1;
      busy.current = false;
    }
  }

  // Look for the page a few times a second; shoot once it holds still.
  useEffect(() => {
    if (!ready) return;
    let timer = 0, steady = 0;
    let last: Corners | null = null;
    const look = () => {
      if (video.current?.videoWidth && !busy.current) {
        const canvas = grab(440);
        const corners = detectPaperCorners(canvas);
        if (shot.current && change(signature(canvas), shot.current) > 11) shot.current = null;
        setFrame({ corners, width: canvas.width, height: canvas.height });
        steady = corners && last && drift(corners, last) < .025 ? steady + 1 : 0;
        last = corners;
        canvas.width = canvas.height = 1;
        if (auto && steady >= 3 && !shot.current) { steady = 0; void capture(); }
      }
      timer = window.setTimeout(look, 300);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [ready, auto]);

  async function toggleTorch() {
    try {
      await track.current?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch { setTorch(null); }
  }

  return <section aria-label="Tarama kamerası" className="fixed inset-0 z-30 flex h-[100dvh] flex-col bg-black text-white">
    <div className="flex items-center justify-between gap-2 p-2">
      <button type="button" aria-label="Kamerayı kapat" className={chip + ' bg-white/10'} onClick={() => onDone(files.current)}><X className="size-5" /></button>
      <button type="button" aria-pressed={auto} className={chip + (auto ? ' bg-blue-600' : ' bg-white/10')} onClick={() => setAuto(!auto)}>Otomatik çekim: {auto ? 'açık' : 'kapalı'}</button>
      <button type="button" aria-label="Flaş" aria-pressed={!!torch} disabled={torch === null} className={chip + (torch ? ' bg-amber-500' : ' bg-white/10')} onClick={() => void toggleTorch()}><Zap className="size-5" /></button>
    </div>
    <div className="relative min-h-0 flex-1">
      <video ref={video} muted playsInline aria-label="Canlı kamera önizlemesi" className="absolute inset-0 size-full object-contain" />
      {frame.corners && <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${frame.width} ${frame.height}`}>
        <polygon points={frame.corners.map(p => `${p.x * frame.width},${p.y * frame.height}`).join(' ')}
          fill="rgba(37,99,235,.2)" stroke="#60a5fa" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>}
      {flash && <div aria-hidden="true" className="absolute inset-0 bg-white/70" />}
      {!error && <p role="status" className="absolute inset-x-0 bottom-2 text-center text-xs font-semibold drop-shadow">
        {!ready ? 'Kamera izni bekleniyor…' : count >= LIMIT ? 'Sayfa sınırına ulaşıldı.' : frame.corners ? 'Sayfa bulundu, sabit tut' : 'Sayfayı koyu bir zemine koy'}
      </p>}
      {error && <p role="alert" className="absolute inset-x-6 top-1/3 text-center text-sm">Kamera açılamadı. Telefonun kendi kamerasını kullanabilirsin.</p>}
    </div>
    <div className="grid grid-cols-3 items-center gap-2 p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
      <button type="button" className={chip + ' justify-self-start bg-white/10'} onClick={() => onFallback(files.current)}><Image className="size-4" /> Telefon</button>
      <button type="button" aria-label="Sayfa çek" disabled={!ready || error || count >= LIMIT} onClick={() => void capture()}
        className="size-16 justify-self-center rounded-full border-4 border-white bg-white/90 ring-2 ring-white/40 disabled:opacity-40" />
      <button type="button" className={chip + ' justify-self-end bg-blue-600'} onClick={() => onDone(files.current)}>{count ? `Bitti (${count})` : 'Bitti'}</button>
    </div>
  </section>;
}
