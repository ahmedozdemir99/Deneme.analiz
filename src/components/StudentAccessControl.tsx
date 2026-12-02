import { useCallback, useEffect, useState } from 'react';
import type { StudentProfile } from '../types/exam';
import { linkStudentEmail, listStudentEmails, unlinkStudentEmail } from '../utils/studentAccess';

export function StudentAccessControl({ student }: { student: StudentProfile }) {
  const [email, setEmail] = useState('');
  const [emails, setEmails] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    setEmails(await listStudentEmails(student));
  }, [student]);

  useEffect(() => {
    void refresh().catch(() => setError('Eşleşen hesaplar okunamadı.'));
  }, [refresh]);

  async function update(action: () => Promise<void>, success: string) {
    setPending(true);
    setMessage('');
    setError('');
    try {
      await action();
      setMessage(success);
      setEmail('');
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error && !('code' in reason) ? reason.message : 'İşlem tamamlanamadı. Tekrar deneyin.');
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">Öğrenci girişi</summary>
      <form className="mt-3 grid gap-2 sm:flex sm:items-end" onSubmit={event => {
        event.preventDefault();
        void update(() => linkStudentEmail(student, email), 'Hesap eşleştirildi. Öğrenci bu Google hesabıyla giriş yapabilir.');
      }}>
        <label className="grid flex-1 gap-1 text-sm text-slate-700">
          Öğrencinin Google e-postası
          <input type="email" required maxLength={254} autoComplete="off" value={email}
            onChange={event => setEmail(event.target.value)}
            className="min-h-11 rounded-lg border border-slate-300 px-3" />
        </label>
        <button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white disabled:opacity-60">
          Hesabı Eşleştir
        </button>
      </form>
      {message && <p role="status" className="mt-2 text-sm text-green-800">{message}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
      {!!emails.length && <ul className="mt-3">
        {emails.map(account => (
          <li key={account} className="flex items-center justify-between gap-2 border-t border-slate-100 py-2 text-sm">
            <span className="break-all">{account}</span>
            <button type="button" disabled={pending} onClick={() => {
              if (window.confirm('Bu hesabın öğrenci raporuna erişimi kaldırılsın mı?')) {
                void update(() => unlinkStudentEmail(student, account), 'Öğrenci erişimi kaldırıldı.');
              }
            }} className="min-h-10 shrink-0 px-2 font-medium text-red-800 disabled:opacity-60">Erişimi Kaldır</button>
          </li>
        ))}
      </ul>}
    </details>
  );
}
