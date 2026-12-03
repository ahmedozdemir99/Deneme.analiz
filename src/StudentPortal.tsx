import { useEffect, useState } from 'react';
import { StudentDetailView } from './components/StudentDetailView';
import { linkDenemeStudent, readStudentResults, unlinkDenemeStudent } from './studentAccess';
import type { StudentProfile } from './types/exam';
import { getSortedExams } from './utils/analytics';

export function StudentPortal({ uid, onSignOut }: { uid: string; onSignOut: () => void }) {
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [revision, setRevision] = useState(0);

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
  }, [uid, revision]);

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-bold text-slate-900">Deneme Sonuçlarım</h1>
        <button type="button" onClick={onSignOut} className="rounded-lg border px-4 py-2 text-sm font-medium">Çıkış yap</button>
      </header>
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
          ) : student ? (
            <p>Ortak arşivde henüz katıldığınız bir denemenin sonucu yok.</p>
          ) : (
            <>
              <p>Sonuçlarınızı görmek için okul yöneticinizin Google hesabınızı öğrenci kaydınızla eşleştirmesi gerekiyor.</p>
              <p className="break-all">Hesap kodunuz <code className="rounded bg-slate-100 px-1.5 py-1">{uid}</code></p>
            </>
          )}
          {status !== 'loading' && (
            <button type="button" className="rounded-lg border px-3 py-2 font-medium" onClick={() => {
              setStatus('loading');
              setRevision((value) => value + 1);
            }}>Yenile</button>
          )}
        </section>
      )}
    </main>
  );
}

export function StudentLinkControl({ student }: { student: StudentProfile }) {
  const [uid, setUid] = useState('');
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const accountId = uid.trim();
  const valid = /^[A-Za-z0-9_-]{1,128}$/.test(accountId);

  const changeLink = async (remove: boolean) => {
    if (!valid || working) return;
    if (!window.confirm(remove
      ? `${student.name} için bu hesabın sonuç erişimi kaldırılsın mı?`
      : `${accountId} hesabına ${student.name} (${student.numara}) adlı öğrencinin sonuçlarını görme yetkisi verilsin mi?`)) return;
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
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-48 flex-col gap-1 text-sm">
          Öğrencinin hesap kodu
          <input value={uid} onChange={(event) => setUid(event.target.value)} className="rounded-lg border px-3 py-2" />
        </label>
        <button type="button" disabled={!valid || working} onClick={() => void changeLink(false)} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Eşleştir</button>
        <button type="button" disabled={!valid || working} onClick={() => void changeLink(true)} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50">Erişimi kaldır</button>
      </div>
      {notice && <p role="status" className="text-sm">{notice}</p>}
    </section>
  );
}
