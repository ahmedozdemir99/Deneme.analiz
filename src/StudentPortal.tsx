import { useEffect, useState } from 'react';
import { StudentDetailView } from './components/StudentDetailView';
import { linkDenemeStudent, listDenemeAccounts, readStudentResults, unlinkDenemeStudent, type DenemeAccount } from './studentAccess';
import type { StudentProfile } from './types/exam';
import { getSortedExams } from './utils/analytics';

export function StudentPortal({ uid, onRefresh, onSignOut }: { uid: string; onRefresh: () => void; onSignOut: () => void }) {
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let active = true;
    readStudentResults(uid).then(
      (record) => {
        if (!active) return;
        setStudent(record);
        setStatus('ready');
      },
      () => { if (active) setStatus('error'); },
    );
    return () => { active = false; };
  }, [uid]);

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900">Öğrenci Alanı</h1>
        <div className="flex gap-2">
          <button type="button" onClick={onRefresh} disabled={status === 'loading'} className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50">Yenile</button>
          <button type="button" onClick={onSignOut} className="rounded-lg border px-4 py-2 text-sm font-medium">Çıkış yap</button>
        </div>
      </header>
      <h2 className="text-lg font-semibold text-slate-900">Deneme Sonuçlarım</h2>
      {status === 'ready' && student && getSortedExams(student).length > 0 ? (
        <>
          <nav aria-label="Sonuç bölümleri" className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium text-blue-800">
            <a className="py-2 underline" href="#deneme-gecmisi">Deneme geçmişi ve sıralamalar</a>
            <a className="py-2 underline" href="#ilerleme-grafikleri">İlerleme grafikleri</a>
            <a className="py-2 underline" href="#ders-eksikleri">Ders ders eksikler</a>
          </nav>
          <StudentDetailView student={student} />
        </>
      ) : (
        <section className="space-y-3 rounded-xl border bg-white p-5 text-sm text-slate-700">
          {status === 'loading' ? (
            <p role="status">Sonuçlar yükleniyor…</p>
          ) : status === 'error' ? (
            <p role="alert">Sonuçlar görüntülenemedi. Bağlantınızı kontrol edin. Sorun sürerse okul yöneticinizle görüşün.</p>
          ) : (
            <p>Henüz görüntülenecek deneme sonucunuz yok. Sonuçlarınız paylaşıldığında burada görünür.</p>
          )}
        </section>
      )}
    </main>
  );
}

export function StudentLinkControl({ student, directoryAdminUid }: { student: StudentProfile; directoryAdminUid?: string }) {
  const [uid, setUid] = useState('');
  const [accounts, setAccounts] = useState<DenemeAccount[] | null>(null);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [query, setQuery] = useState('');
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const accountId = uid.trim();
  const valid = /^[A-Za-z0-9_-]{1,128}$/.test(accountId);
  const selectedAccount = accounts?.find((account) => account.uid === accountId);
  const search = query.trim().toLocaleLowerCase('tr');
  const filteredAccounts = accounts?.filter((account) => account.displayName.toLocaleLowerCase('tr').includes(search) ||
    account.email.toLowerCase().includes(query.trim().toLowerCase()) || account.uid.includes(query.trim()));

  const loadAccounts = async () => {
    if (!directoryAdminUid) return;
    setLoadingAccounts(true);
    setNotice('');
    try {
      setAccounts(await listDenemeAccounts(directoryAdminUid));
      setUid('');
    } catch {
      setNotice('Google hesapları yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.');
    } finally {
      setLoadingAccounts(false);
    }
  };

  const changeLink = async (remove: boolean) => {
    if (!valid || working) return;
    const accountLabel = selectedAccount?.email || accountId;
    if (!window.confirm(remove
      ? `${accountLabel} hesabının ${student.name} adlı öğrencinin sonuçlarına erişimi kaldırılsın mı?`
      : `${accountLabel} hesabına ${student.name} (${student.numara}) adlı öğrencinin sonuçlarını görme yetkisi verilsin mi?`)) return;
    setWorking(true);
    setNotice('');
    try {
      if (remove) await unlinkDenemeStudent(accountId, student);
      else await linkDenemeStudent(accountId, student);
      setNotice(remove ? 'Öğrenci erişimi kaldırıldı.' : 'Öğrenci hesabı eşleştirildi.');
    } catch (error) {
      setNotice(error instanceof Error && !('code' in error) ? error.message : 'İşlem tamamlanamadı. Bağlantıyı ve yönetici yetkisini kontrol edin.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <section className="mb-5 space-y-3 rounded-xl border bg-white p-4">
      <h2 className="text-sm font-semibold">Öğrenci erişimi</h2>
      {directoryAdminUid && !accounts && (
        <button type="button" onClick={() => void loadAccounts()} disabled={loadingAccounts || working}
          className="min-h-10 rounded-lg border px-3 text-sm font-medium disabled:opacity-50">
          {loadingAccounts ? 'Hesaplar yükleniyor…' : 'Google hesabı bul'}
        </button>
      )}
      {accounts && (
        <label className="block max-w-md text-sm">
          Ad veya e-posta ile ara
          <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setUid(''); }}
            className="mt-1 block min-h-10 w-full rounded-lg border px-3" />
        </label>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {filteredAccounts ? (
          <label className="flex w-full min-w-0 max-w-md flex-col gap-1 text-sm">
            Google hesabı
            <select value={uid} onChange={(event) => setUid(event.target.value)} className="min-h-10 rounded-lg border px-3">
              <option value="">{filteredAccounts.length ? 'Hesap seçin' : 'Hesap bulunamadı'}</option>
              {filteredAccounts.map((account) => (
                <option key={account.uid} value={account.uid}>{account.displayName} ({account.email || account.uid})</option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex min-w-48 flex-col gap-1 text-sm">
            Hesap kodu (varsa)
            <input value={uid} onChange={(event) => setUid(event.target.value)} className="rounded-lg border px-3 py-2" />
          </label>
        )}
        <button type="button" disabled={!valid || working} onClick={() => void changeLink(false)} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Eşleştir</button>
        <button type="button" disabled={!valid || working} onClick={() => void changeLink(true)} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50">Erişimi kaldır</button>
      </div>
      {notice && <p role="status" className="text-sm">{notice}</p>}
    </section>
  );
}
