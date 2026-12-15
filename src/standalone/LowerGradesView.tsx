import { useMemo, useState } from 'react';
import { BookOpen, ChartNoAxesColumn, FileUp, FolderArchive, Trophy, Users } from 'lucide-react';
import { UploadModal } from '../components/UploadModal';
import { SUBJECT_LIST, type ExamArchiveState, type LowerGrade, type ParsedExamBundle, type StudentExamRecord } from '../types/exam';
import { deleteExamFromState, mergeExamBundle, renameExamInState } from '../utils/storage';
import { requireLowerGradeBundle } from './lowerGradeImport';
import { formatTrNumber as n } from '../utils/analytics';

type Props = { grade: LowerGrade; archive: ExamArchiveState; onChange: (archive: ExamArchiveState) => boolean };
type Mode = 'cards' | 'rank' | 'summary' | 'archive';
const tabClasses = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors';
const cardClasses = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';
const actionClasses = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800';
const mean = (rows: StudentExamRecord[]) => rows.length ? rows.reduce((sum,row) => sum + row.toplam.net, 0) / rows.length : undefined;
const resultsFor = (records: StudentExamRecord[], examId: string) => examId ? records.filter(r => r.examId === examId) : records;
const hasScore = (number: number) => Number.isFinite(number) && number > 0;
const gradeSubjectLabel = (key: string, original: string) => key === 'tarih' ? 'Sosyal Bilgiler' : original;

export function LowerGradesView({ grade, archive, onChange }: Props) {
  const [mode, setMode] = useState<Mode>('cards');
  const [upload, setUpload] = useState(false);
  const [exam, setExam] = useState('');
  const [section, setSection] = useState('');
  const [search, setSearch] = useState('');
  const [studentId, setStudent] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [rename, setRename] = useState<{id: string; name: string} | null>(null);
  const exams = useMemo(() => [...archive.exams].sort((a,b) => a.examOrder-b.examOrder), [archive.exams]);
  const sections = useMemo(() => [...new Set(archive.students.map(s => s.sinif))].sort((a,b) => a.localeCompare(b, 'tr')), [archive.students]);
  const sourceRows = useMemo(() => archive.students.map(profile => {
    const selected = resultsFor(profile.exams, exam);
    return { profile, selected, net: mean(selected) };
  }).filter(row => row.selected.length), [archive.students, exam]);
  const rows = useMemo(() => sourceRows.filter(({ profile }) => {
    const query = search.trim().toLocaleLowerCase('tr');
    return (!section || profile.sinif === section) &&
      (!query || `${profile.name} ${profile.numara}`.toLocaleLowerCase('tr').includes(query));
  }), [sourceRows, search, section]);
  const detail = archive.students.find(s => s.id === studentId);
  const ranking = [...rows].sort((a,b) => (b.net ?? 0) - (a.net ?? 0) || a.profile.name.localeCompare(b.profile.name, 'tr'));
  const shownMode = detail && mode === 'cards' ? 'detail' : mode;
  const examScope = exam ? exams.filter(e => e.id === exam) : exams;

  function commit(next: ExamArchiveState, text: string) {
    if (!onChange(next)) throw new Error('Cihazdaki ara sınıf arşivine kaydedilemedi. Mevcut arşiv korunuyor.');
    setMessage(text);
  }
  function importBundles(bundles: ParsedExamBundle[], targetExamId?: string) {
    // Validate every selected file before any local change.
    bundles.forEach(bundle => requireLowerGradeBundle(bundle, grade));
    let state = archive;
    let totalRecords = 0, matchedCount = 0, newStudentsCount = 0;
    for (const bundle of bundles) {
      const result = mergeExamBundle(state, bundle, targetExamId);
      state = result.nextState;
      totalRecords += bundle.records.length;
      matchedCount += result.matchedCount;
      newStudentsCount += result.newStudentsCount;
    }
    commit(state, `${grade}. sınıf arşivine ${totalRecords} sonuç işlendi. Bulut yedeği için Buluta Yedekle’yi seçin.`);
    setExam(targetExamId || '');
    setStudent(null);
    return { totalRecords, matchedCount, newStudentsCount, examCount: bundles.length };
  }
  function remove(id: string) {
    const item = exams.find(e => e.id === id);
    if (!item || !window.confirm(`“${item.name}” yalnızca ${grade}. sınıf arşivinden kaldırılsın mı?`)) return;
    try {
      commit(deleteExamFromState(archive, id), 'Deneme cihazdaki ara sınıf arşivinden kaldırıldı.');
      if (exam === id) setExam('');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Kayıt kaldırılmadı.'); }
  }
  function submitRename(e: React.FormEvent) {
    e.preventDefault();
    if (!rename?.name.trim()) return;
    try {
      commit(renameExamInState(archive, rename.id, rename.name.trim()), 'Deneme adı güncellendi.');
      setRename(null);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Deneme adı güncellenmedi.'); }
  }
  const tabs = [
    { id: 'cards', text: 'Öğrenci Kartları', Icon: Users },
    { id: 'rank', text: 'Sıralama', Icon: Trophy },
    { id: 'summary', text: 'Şubeler ve Gelişim', Icon: ChartNoAxesColumn },
    { id: 'archive', text: 'Deneme Arşivi', Icon: FolderArchive },
  ] as const;
  const labelClass = 'flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600';
  const selectClass = 'min-h-11 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
  return <section className="space-y-5" aria-label={`${grade}. sınıf deneme analizi`}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-wide text-blue-700">Ara Sınıflar</p>
        <h1 className="text-2xl font-extrabold text-slate-950">{grade}. Sınıf Deneme Analizi</h1>
        <p className="mt-1 text-sm text-slate-600">Sıralama toplam nete göre yapılır. Puan yalnızca sonuç dosyasında varsa gösterilir.</p>
      </div>
      <button type="button" className={actionClasses} onClick={() => setUpload(true)}><FileUp className="size-4" /> Deneme Yükle</button>
    </div>
    {message && <p role="status" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950">{message}</p>}
    <nav className="flex flex-wrap gap-2" aria-label="Ara sınıf bölümleri">
      {tabs.map(({ id, text, Icon }) => <button key={id} type="button" aria-pressed={mode === id}
        className={`${tabClasses} ${mode === id ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-blue-50'}`}
        onClick={() => { setMode(id); setStudent(null); }}><Icon className="size-4" />{text}</button>)}
    </nav>
    {shownMode !== 'archive' && shownMode !== 'detail' && <div className="grid gap-3 sm:grid-cols-3">
      <label className={labelClass}>Deneme<select className={selectClass} value={exam} onChange={e => setExam(e.target.value)}>
        <option value="">Tüm denemeler</option>{exams.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select></label>
      <label className={labelClass}>Şube<select className={selectClass} value={section} onChange={e => setSection(e.target.value)}>
        <option value="">Tüm şubeler</option>{sections.map(s => <option key={s}>{s}</option>)}
      </select></label>
      {shownMode !== 'summary' && <label className={labelClass}>Öğrenci ara<input className={selectClass} value={search} onChange={e => setSearch(e.target.value)} placeholder="Ad veya okul numarası" /></label>}
    </div>}
    {shownMode === 'cards' && (rows.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(({ profile, selected, net }) => <button className={`${cardClasses} text-left hover:border-blue-400 hover:bg-blue-50`} key={profile.id}
        type="button" onClick={() => setStudent(profile.id)}>
        <p className="break-words font-bold text-slate-950">{profile.name}</p>
        <p className="mt-1 text-sm text-slate-600">{profile.sinif} · {profile.numara} · {selected.length} deneme</p>
        <p className="mt-3 text-xl font-black text-blue-800">{n(net)} <small className="text-xs">ort. net</small></p>
        {selected.length === 1 && hasScore(selected[0].lgsPuan) && <p className="mt-1 text-sm text-slate-600">Dosyadaki puan: {n(selected[0].lgsPuan)}</p>}
      </button>)}
    </div> : <p className={cardClasses}>Bu seçimde öğrenci sonucu yok. Yeni sonuçları Deneme Yükle ile ekleyebilirsin.</p>)}
    {shownMode === 'detail' && detail && <div className="space-y-4">
      <button type="button" className={`${tabClasses} border-slate-300 bg-white text-slate-800`} onClick={() => setStudent(null)}>← Öğrenci Kartları</button>
      <div className={cardClasses}><h2 className="text-xl font-extrabold">{detail.name}</h2><p className="text-sm text-slate-600">{detail.sinif} · No: {detail.numara}</p></div>
      {[...detail.exams].sort((a,b) => b.examOrder - a.examOrder).map(r => <article key={r.examId} className={cardClasses}>
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">{r.examName}</h3><p className="font-bold text-blue-800">{n(r.toplam.net)} net</p></div>
        {hasScore(r.lgsPuan) && <p className="text-sm text-slate-600">Dosyadaki puan: {n(r.lgsPuan)}</p>}
        <div className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          {SUBJECT_LIST.map(({ key,label }) => <div className="rounded-lg bg-slate-50 px-2 py-1.5" key={key}>
            {gradeSubjectLabel(key,label)}: {n(r.subjects[key]?.net)}
          </div>)}
        </div>
        {!!r.kazanimlar.length && <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">Kazanım sonuçları ({r.kazanimlar.length})</summary>
          <ul className="mt-2 list-disc pl-5">{r.kazanimlar.map((k,i) => <li key={i}>{k.text}</li>)}</ul></details>}
      </article>)}
    </div>}
    {shownMode === 'rank' && <div className={cardClasses}>
      {!ranking.length ? <p>Sıralanacak sonuç yok.</p> : <div className="overflow-x-auto">
        <table className="w-full min-w-[26rem] text-left text-sm"><thead><tr className="border-b border-slate-200 text-slate-600">
          <th scope="col" className="p-2">Sıra</th><th scope="col" className="p-2">Öğrenci</th><th scope="col" className="p-2">Şube</th>
          <th scope="col" className="p-2">Deneme</th><th scope="col" className="p-2">Ort. toplam net</th>
          {exam && <th scope="col" className="p-2">Dosyadaki puan</th>}
        </tr></thead><tbody>{ranking.map(({ profile, selected, net }, idx) => <tr className="border-b border-slate-100" key={profile.id}>
          <td className="p-2">{(ranking.findIndex(row => row.net === net) || 0) + 1}</td>
          <td className="p-2"><button type="button" className="min-h-10 text-left font-semibold text-blue-800 hover:underline" onClick={() => { setMode('cards'); setStudent(profile.id); }}>{profile.name}</button></td>
          <td className="p-2">{profile.sinif}</td><td className="p-2">{selected.length}</td><td className="p-2 font-semibold">{n(net)}</td>
          {exam && <td className="p-2">{hasScore(selected[0].lgsPuan) ? n(selected[0].lgsPuan) : '—'}</td>}
        </tr>)}</tbody></table>
      </div>}
    </div>}
    {shownMode === 'summary' && <div className="grid gap-4 lg:grid-cols-2">
      <div className={cardClasses}><h2 className="font-bold">Şube Karşılaştırması</h2>
        {sections.filter(s => !section || s === section).map(s => {
          const students = sourceRows.filter(r => r.profile.sinif === s);
          return <div key={s} className="mt-2 flex justify-between gap-2 rounded-lg bg-slate-50 p-2 text-sm"><span>{s} · {students.length} öğrenci</span><strong>{n(mean(students.flatMap(r => r.selected)))} net</strong></div>;
        })}{!sections.length && <p className="mt-2 text-sm text-slate-600">Henüz şube sonucu yok.</p>}
      </div>
      <div className={cardClasses}><h2 className="font-bold">Denemeler Arası Gelişim</h2>
        {(() => {
          const scores = examScope.map(e => ({ ...e, score: mean(archive.students.filter(p => !section || p.sinif === section).flatMap(p => resultsFor(p.exams,e.id))) }));
          const max = Math.max(1, ...scores.map(e => Math.abs(e.score ?? 0)));
          return scores.length ? scores.map(e => <div key={e.id} className="mt-3">
            <div className="flex justify-between gap-3 text-sm"><span className="break-words">{e.name}</span><strong className="shrink-0">{n(e.score)} net</strong></div>
            <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div style={{ width: `${Math.abs(e.score ?? 0)/max*100}%` }} className={`h-full rounded-full ${(e.score ?? 0) < 0 ? 'bg-rose-600' : 'bg-blue-600'}`} /></div>
          </div>) : <p className="mt-2 text-sm text-slate-600">Henüz deneme yüklenmedi.</p>;
        })()}
      </div>
    </div>}
    {shownMode === 'archive' && <div className="space-y-3">
      {!exams.length && <p className={cardClasses}><BookOpen className="mb-2 size-5 text-blue-700" /> Henüz {grade}. sınıf denemesi yok.</p>}
      {exams.map(e => <article key={e.id} className={`${cardClasses} flex flex-wrap items-center justify-between gap-3`}>
        <div><h2 className="break-words font-bold">{e.examOrder}. {e.name}</h2><p className="text-sm text-slate-600">{e.examDate} · {archive.students.filter(p => p.exams.some(r => r.examId === e.id)).length} öğrenci sonucu</p></div>
        {rename?.id === e.id ? <form onSubmit={submitRename} className="flex flex-wrap items-center gap-2">
          <input aria-label="Yeni deneme adı" value={rename.name} onChange={event => setRename({ id: e.id, name: event.target.value })} className={selectClass} required />
          <button type="submit" className={`${tabClasses} border-blue-700 bg-blue-700 text-white`}>Kaydet</button>
          <button type="button" className={`${tabClasses} border-slate-200`} onClick={() => setRename(null)}>İptal</button>
        </form> : <div className="flex flex-wrap gap-2">
          <button type="button" className={`${tabClasses} border-slate-200`} onClick={() => { setExam(e.id); setMode('cards'); }}>Sonuçlar</button>
          <button type="button" className={`${tabClasses} border-slate-200`} onClick={() => setRename({id:e.id,name:e.name})}>Adı Düzenle</button>
          <button type="button" className={`${tabClasses} border-rose-200 text-rose-800`} onClick={() => remove(e.id)}>Kaldır</button>
        </div>}
      </article>)}
      <p className="text-sm text-slate-600">Bulut ve dosya yedekleri uygulamanın ortak yedekleme menüsünden alınır.</p>
    </div>}
    {upload && <UploadModal isOpen onClose={() => setUpload(false)} lowerGrade={grade} existingExams={exams}
      nextExamOrder={Math.max(0, ...exams.map(e => e.examOrder)) + 1} onBundlesParsed={importBundles} />}
  </section>;
}
