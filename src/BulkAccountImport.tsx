import { useRef, useState } from 'react';
import { downloadAccountTemplate, previewAccountFile, saveAccountImports } from './bulkAccounts';

type Preview = Awaited<ReturnType<typeof previewAccountFile>>;

export function BulkAccountImport() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState(new Set<string>());
  const [failed, setFailed] = useState(new Set<string>());
  const entries = preview?.rows.flatMap((row) => 'entry' in row && !saved.has(row.email) ? [row.entry] : []) ?? [];

  const load = async (file: File) => {
    setBusy(true);
    setNotice('');
    setPreview(null);
    setSaved(new Set());
    setFailed(new Set());
    try {
      setPreview(await previewAccountFile(file));
    } catch (error) {
      setNotice(error instanceof Error && !('code' in error) ? error.message : 'Dosya veya ortak arşiv okunamadı.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!preview?.available || busy || !entries.length) return;
    if (!window.confirm(`${entries.length} hesap için erişim ayarları kaydedilsin mi? Listedeki roller kullanıcı giriş yaptığında Deneme Analiz ve Bilge Akademi’de geçerli olur.`)) return;
    setBusy(true);
    setNotice('');
    try {
      const result = await saveAccountImports(entries);
      setSaved((previous) => new Set([...previous, ...entries.filter((entry) => !result.failed.has(entry.email)).map((entry) => entry.email)]));
      setFailed(result.failed);
      setNotice(`${result.saved} hesap kaydedildi.${result.failed.size ? ` ${result.failed.size} hesap kaydedilemedi.` : ''}`);
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    try { downloadAccountTemplate(); }
    catch { setNotice('Excel şablonu indirilemedi.'); }
  };

  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer font-semibold text-slate-900">Toplu hesap yükle</summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-slate-600">Excel veya CSV dosyasına E-posta ve Rol, öğrenci satırlarına ayrıca Okul No yazın. E-posta, girişte kullanılacak Google hesabına ait olmalı.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={download} className="min-h-10 rounded-lg border px-3 text-sm">Excel şablonunu indir</button>
          <button type="button" onClick={() => fileInput.current?.click()} disabled={busy} className="min-h-10 rounded-lg border px-3 text-sm disabled:opacity-50">Dosya seç</button>
          <input ref={fileInput} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void load(file);
          }} />
        </div>
        {notice && <p role="status" className="text-sm">{notice}</p>}
        {busy && <p role="status" className="text-sm">İşlem sürüyor…</p>}
        {preview && (
          <>
            {!preview.available && <p role="alert" className="text-sm text-slate-700">Önizleme hazır. Toplu kaydetme için Firebase’de hesap aktarımı kuralının yayımlanması gerekiyor.</p>}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[38rem] text-left text-sm">
                <thead className="border-b"><tr><th className="p-2">Satır</th><th className="p-2">E-posta</th><th className="p-2">Rol</th><th className="p-2">Öğrenci</th><th className="p-2">Durum</th></tr></thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr key={row.line} className="border-b border-slate-100 align-top">
                      <td className="p-2">{row.line}</td><td className="break-all p-2">{row.email || '—'}</td><td className="p-2">{row.role || '—'}</td>
                      <td className="p-2">{row.name ? `${row.name} (${row.number})` : row.number || '—'}</td>
                      <td className="p-2">{'error' in row ? row.error : saved.has(row.email) ? 'Kaydedildi' : failed.has(row.email) ? 'Kaydedilemedi' : 'Hazır'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" disabled={busy || !entries.length || !preview.available} onClick={() => void save()}
              className="min-h-11 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white disabled:opacity-50">
              {entries.length} hazır hesabı kaydet
            </button>
          </>
        )}
      </div>
    </details>
  );
}
