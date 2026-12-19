import { useEffect, useRef } from 'react';
import type { CloudRestorePreview } from '../utils/localBackupReceipt';

export function CloudRestoreConfirmation({ preview, onAnswer }: {
  preview: CloudRestorePreview;
  onAnswer: (approved: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="cloud-restore-title"
      className="no-print m-auto max-h-[85dvh] w-[min(92vw,30rem)] overflow-auto rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/45"
      onCancel={event => { event.preventDefault(); onAnswer(false); }}>
      <h2 id="cloud-restore-title" className="text-base font-bold">Ortak bulut yedeğini geri yükle</h2>
      {preview.savedAt && <p className="mt-2 text-xs text-slate-500">Yedek tarihi: {preview.savedAt.toLocaleString('tr-TR')}</p>}
      <p className="mt-2 rounded-lg bg-blue-50 p-3 text-sm font-medium text-blue-900">{preview.summary}</p>
      <p className="mt-3 text-sm text-slate-700">Yedekteki kayıtlar cihazdaki arşivin ilgili bölümlerinin yerini alır. Yedekte bulunmayan ara sınıflar korunur. Yerel değişiklikler varsa önce JSON yedeği alın. Bulut yedeği değiştirilmez.</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" autoFocus className="min-h-11 rounded-lg border px-4 text-sm font-semibold"
          onClick={() => onAnswer(false)}>Vazgeç</button>
        <button type="button" className="min-h-11 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white"
          onClick={() => onAnswer(true)}>Bu cihaza geri yükle</button>
      </div>
    </dialog>
  );
}
