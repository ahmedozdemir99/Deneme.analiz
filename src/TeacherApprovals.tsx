import { useCallback, useEffect, useState } from 'react';
import { BulkAccountImport } from './BulkAccountImport';
import { changeDenemeAccountRole, hideApprovalAccount, listDenemeAccounts, listHiddenApprovalAccounts, type DenemeAccount } from './studentAccess';

type AccountList = { status: 'loading' | 'error' } | { status: 'ready'; accounts: DenemeAccount[] };

export function TeacherApprovals({ adminUid }: { adminUid: string }) {
  const [list, setList] = useState<AccountList>({ status: 'loading' });
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const reload = useCallback(async () => {
    setList({ status: 'loading' });
    try {
      const [accounts, hidden] = await Promise.all([listDenemeAccounts(adminUid), listHiddenApprovalAccounts(adminUid)]);
      setList({ status: 'ready', accounts: accounts.filter((account) => !hidden.has(account.uid)) });
    } catch {
      setList({ status: 'error' });
    }
  }, [adminUid]);

  useEffect(() => { void reload(); }, [reload]);

  const changeRole = async (account: DenemeAccount) => {
    const role = account.role === 'student' ? 'teacher' : 'student';
    const identifier = account.email || account.uid;
    const label = `${account.displayName} (${identifier})`;
    const prompt = role === 'teacher'
      ? `${label} hesabı Deneme Analiz ve Bilge Akademi’de öğretmen olarak onaylansın mı?`
      : `${label} hesabının öğretmen onayı Deneme Analiz ve Bilge Akademi’de kaldırılsın mı?`;
    if (!window.confirm(prompt)) return;

    setBusy(account.uid);
    setMessage(null);
    try {
      await changeDenemeAccountRole(account, role);
      setMessage({ text: role === 'teacher' ? 'Öğretmen hesabı onaylandı.' : 'Öğretmen onayı kaldırıldı.' });
      setList((current) => current.status === 'ready' ? {
        status: 'ready',
        accounts: current.accounts.map((entry) => entry.uid === account.uid ? { ...entry, role } : entry),
      } : current);
    } catch (error) {
      const text = error instanceof Error && !('code' in error)
        ? error.message
        : 'Rol güncellenemedi. Bağlantınızı ve yönetici yetkinizi kontrol edin.';
      setMessage({ text, error: true });
    } finally {
      setBusy(null);
    }
  };

  const removeAccount = async (account: DenemeAccount) => {
    if (!window.confirm(`${account.displayName}${account.email ? ` (${account.email})` : ''} Öğretmen Onayları listesinden kaldırılsın mı? Hesap ve erişim yetkileri korunur.`)) return;
    setBusy(account.uid);
    setMessage(null);
    try {
      const persistence = await hideApprovalAccount(adminUid, account.uid);
      setList((current) => current.status === 'ready' ? {
        status: 'ready', accounts: current.accounts.filter((entry) => entry.uid !== account.uid),
      } : current);
      setMessage({ text: persistence === 'device' ? 'Hesap bu cihazdaki onay listesinden kaldırıldı.' : 'Hesap onay listesinden kaldırıldı.' });
    } catch {
      setMessage({ error: true, text: 'Hesap listeden kaldırılamadı.' });
    } finally {
      setBusy(null);
    }
  };

  const query = search.trim();
  const filtered = list.status === 'ready' ? list.accounts.filter((account) =>
    account.displayName.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr')) ||
    account.email.toLowerCase().includes(query.toLowerCase()) || account.uid.includes(query)) : [];

  return (
    <section className="space-y-4" aria-labelledby="teacher-approvals-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="teacher-approvals-title" className="text-xl font-extrabold text-slate-900">Öğretmen Onayları</h1>
          <p className="mt-1 text-sm text-slate-600">Rol değişikliği Deneme Analiz ve Bilge Akademi’de geçerlidir.</p>
        </div>
        <button type="button" onClick={() => { setMessage(null); void reload(); }} disabled={list.status === 'loading' || busy !== null}
          className="min-h-10 rounded-lg border px-3 text-sm disabled:opacity-50">Listeyi yenile</button>
      </div>
      <BulkAccountImport />
      <label className="block max-w-md text-sm font-medium">
        Ad veya e-posta ile ara
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" />
      </label>
      {list.status === 'loading' && <p role="status" className="text-sm">Hesaplar yükleniyor…</p>}
      {list.status === 'error' && <p role="alert" className="text-sm text-red-700">Hesap listesi yüklenemedi. Bağlantınızı kontrol edip listeyi yenileyin.</p>}
      {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'text-sm text-red-700' : 'text-sm text-slate-700'}>{message.text}</p>}
      {list.status === 'ready' && filtered.length === 0 && <p className="text-sm text-slate-600">{query ? 'Aramanıza uygun hesap bulunamadı.' : 'Listelenecek hesap yok.'}</p>}
      <ul className="space-y-2">
        {filtered.map((account) => (
          <li key={account.uid} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-center">
            <div className="min-w-0 break-words text-sm">
              <p className="font-semibold">{account.displayName}</p>
              <p className="text-slate-600">{account.email || account.uid}</p>
              <p className="text-slate-600">{account.role === 'teacher' ? 'Öğretmen' : 'Öğretmen olarak onaylı değil'}</p>
            </div>
            <div className="grid gap-2">
              <button type="button" disabled={busy !== null} onClick={() => void changeRole(account)}
                className="min-h-11 w-full rounded-lg border border-blue-200 px-3 py-2 text-center text-sm font-semibold text-blue-800 disabled:opacity-50">
                {busy === account.uid ? 'İşlem sürüyor…' : account.role === 'teacher' ? 'Öğretmen onayını kaldır' : 'Öğretmen olarak onayla'}
              </button>
              <button type="button" disabled={busy !== null} onClick={() => void removeAccount(account)}
                className="min-h-11 w-full rounded-lg border border-slate-200 px-3 py-2 text-center text-sm font-semibold text-slate-700 disabled:opacity-50">
                Listeden kaldır
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
