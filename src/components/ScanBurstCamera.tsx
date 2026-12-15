import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { canvasBlob, makeCanvas } from '../utils/examScan';

export function ScanBurstCamera({ onDone, onFallback }: {
  onDone: (files: File[]) => void;
  onFallback: (files: File[]) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const files = useRef<File[]>([]);
  const live = useRef(false);
  const [count, setCount] = useState(0);
  const [taking, setTaking] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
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
        if (!active || !video.current) { stream.getTracks().forEach(track => track.stop()); return; }
        held = stream;
        video.current.srcObject = stream;
        await video.current.play();
        if (active) setReady(true);
      } catch {
        held?.getTracks().forEach(track => track.stop());
        if (active) setError(true);
      }
    })();
    return () => { active = false; live.current = false; held?.getTracks().forEach(track => track.stop()); };
  }, []);

  async function capture() {
    if (taking || !video.current?.videoWidth || files.current.length >= 50) return;
    setTaking(true);
    const source = video.current;
    const scale = Math.min(1, 3200 / Math.max(source.videoWidth, source.videoHeight));
    const canvas = makeCanvas(source.videoWidth * scale, source.videoHeight * scale);
    try {
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await canvasBlob(canvas, .96);
      if (!live.current) return;
      files.current.push(new File([blob], `Seri-tarama-${String(files.current.length + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' }));
      setCount(files.current.length);
    } catch { if (live.current) setError(true); }
    finally {
      canvas.width = canvas.height = 1;
      if (live.current) setTaking(false);
    }
  }

  return <section aria-label="Seri kamera" className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
    {!error && <div className="relative grid place-items-center overflow-hidden rounded-lg bg-slate-900">
      <video ref={video} muted playsInline aria-label="Canlı kamera önizlemesi" className="max-h-[52dvh] w-full object-contain" />
      {ready && <div aria-hidden="true" className="pointer-events-none absolute inset-[8%] rounded-lg border border-dashed border-white/80" />}
      {!ready && <p role="status" className="absolute text-sm text-white">Kamera izni bekleniyor…</p>}
    </div>}
    {error && <p role="alert" className="text-sm text-slate-700">Seri kamera açılamadı. Telefonun fotoğraf çekme ekranını kullanabilirsin.</p>}
    <p role="status" className="my-2 text-xs font-semibold text-slate-700">{count} fotoğraf çekildi{count === 50 ? ' · Bu serideki sınıra ulaşıldı.' : ''}</p>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" disabled={taking || (!error && (!ready || count >= 50))} onClick={() => error ? onFallback(files.current) : void capture()}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-700 px-2 text-xs font-bold text-white disabled:opacity-45">
        <Camera className="size-4" /> {error ? 'Telefon kamerası' : 'Sayfa çek'}
      </button>
      <button type="button" disabled={taking} onClick={() => onDone(files.current)}
        className="min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 disabled:opacity-45">
        {count ? 'Sayfaları ekle ve bitir' : 'Kamerayı kapat'}
      </button>
    </div>
  </section>;
}
