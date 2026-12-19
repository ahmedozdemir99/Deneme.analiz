import { LowerBranchArchiveControls } from '../standalone/LowerBranchArchiveControls';
import { examPresentation } from '../utils/examPresentation';
import { lowerGradeClass } from '../standalone/lowerGradeImport';
import { branchStudentId } from '../utils/branchHistory';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { type LowerGrade, type SubjectKey } from '../types/exam';
import { downloadBranchTemplate, parseBranchExcel } from '../utils/branchAnalysis';
import type { BranchExam } from '../utils/branchHistory';
import { resultFileId, withUploadLock } from '../utils/branchImportSupport';
import { importBranchExam, readBranchExams, updateBranchExams } from '../utils/branchArchive';
import { BranchArchiveControls } from './BranchArchiveControls';
import { BranchHistory } from './BranchHistory';
import { BranchReport } from './BranchReport';
import { parseBranchPdf } from '../utils/pdfParser';

const ZipGradeOpticalPanel = lazy(() => import('./ZipGradeOpticalPanel').then(module => ({ default: module.ZipGradeOpticalPanel })));

const field = 'mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const panel = 'min-w-0 [overflow-wrap:anywhere] rounded-xl border border-slate-200 bg-white p-4 sm:p-5';

type ScopedBranchArchive = {
  grade: LowerGrade;
  exams: BranchExam[];
  update: typeof updateBranchExams;
};

export function BranchAnalysisView({ scope }: { scope?: ScopedBranchArchive } = {}) {
  const lowerGrade = scope?.grade;
  const { subjects: SUBJECT_LIST, subjectMap: SUBJECT_MAP } = examPresentation(lowerGrade);
  const readArchive = () => scope?.exams ?? readBranchExams();
  const updateArchive = scope?.update ?? updateBranchExams;
  const ArchiveControls = scope ? LowerBranchArchiveControls : BranchArchiveControls;
  const [exams, setExams] = useState(readArchive);
  useEffect(() => {
    if (lowerGrade) return;
    const refresh = () => setExams(readBranchExams());
    window.addEventListener('deneme-branch-archive-changed', refresh);
    return () => window.removeEventListener('deneme-branch-archive-changed', refresh);
  }, [lowerGrade]);
  useEffect(() => { if (scope) setExams(scope.exams); }, [scope?.exams]);
  const [examId, setExamId] = useState(() => exams[0]?.id ?? '');
  const [filter, setFilter] = useState<SubjectKey | 'all'>('all');
  const [subject, setSubject] = useState<SubjectKey>('matematik');
  const [questionCount, setQuestionCount] = useState(lowerGrade ? 0 : SUBJECT_MAP.matematik.questionCount);
  const [file, setFile] = useState<File | null>(null);
  const [classroom, setClassroom] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [entry, setEntry] = useState<'results'|'optical'>('results');
  const [opticalOpened, setOpticalOpened] = useState(false);
  const reportRef = useRef<HTMLElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const jumpTo = (target: HTMLElement | null) => {
    target?.scrollIntoView({block:'start'});
    target?.focus({preventScroll:true});
  };
  const saveOptical = async (draft: Omit<BranchExam, 'id'>) => {
    const fingerprint = new TextEncoder().encode(JSON.stringify(draft));
    const id = await resultFileId(fingerprint.buffer, 'zipgrade_'+draft.subject);
    const item:BranchExam={...draft,id};
    const result = await withUploadLock('branch', () => {
      const imported = importBranchExam(readArchive(), item);
      if (!imported.duplicate) updateArchive(current => importBranchExam(current, item).exams);
      return imported;
    });
    setExams(result.exams);
    setExamId(result.id);
    setFilter(draft.subject);
    setClassroom('');
    requestAnimationFrame(() => {
      reportRef.current?.scrollIntoView({block:'start'});
      reportRef.current?.focus({preventScroll:true});
    });
    return result.duplicate ? 'Bu sonuçlar arşivde zaten kayıtlı.' : draft.results.length+' öğrenci sonucu Branş Analizi’ne eklendi.';
  };
  const filteredExams = useMemo(() => filter === 'all' ? exams : exams.filter((item) => item.subject === filter), [exams, filter]);
  const exam = filteredExams.find((item) => item.id === examId) ?? filteredExams[0];
  const classrooms = useMemo(
    () => [...new Set(exam?.results.map((row) => row.classroom).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr')),
    [exam],
  );
  const results = useMemo(
    () => classroom ? exam?.results.filter((row) => row.classroom === classroom) ?? [] : exam?.results ?? [],
    [exam, classroom],
  );

  return (
    <div className="min-w-0 space-y-5">
      <section className={panel}>
        <h1 className="text-xl font-bold text-slate-900">Branş Denemesi Analizi</h1>
        <nav aria-label="Branş analizinde sonuç ekleme" className="my-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" aria-pressed={entry==='results'} disabled={busy}
            className={`branch-action ${entry==='results'?'border-blue-700 bg-blue-700 text-white':'border-slate-300 bg-white text-blue-800'}`}
            onClick={()=>setEntry('results')}>Sonuç Dosyası Yükle</button>
          <button type="button" aria-pressed={entry==='optical'} disabled={busy}
            className={`branch-action ${entry==='optical'?'border-blue-700 bg-blue-700 text-white':'border-slate-300 bg-white text-blue-800'}`}
            onClick={()=>{setEntry('optical');setOpticalOpened(true);}}>Optik Form Oku</button>
        </nav>
        {exams.length > 0 && <nav aria-label="Branş analizi kısayolları" className="mb-3 grid grid-cols-2 items-stretch gap-2">
          <button type="button" onClick={()=>jumpTo(reportRef.current)}
            className="min-h-11 min-w-0 rounded-lg border border-blue-200 bg-blue-50 px-2 py-2 text-center text-xs leading-tight font-semibold text-blue-800 hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-600 sm:text-sm">
            Deneme Sonuçlarına Git
          </button>
          <button type="button" onClick={()=>jumpTo(historyRef.current)}
            className="min-h-11 min-w-0 rounded-lg border border-blue-200 bg-blue-50 px-2 py-2 text-center text-xs leading-tight font-semibold text-blue-800 hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-600 sm:text-sm">
            Branş Geçmişine Git
          </button>
        </nav>}
        <div hidden={entry!=='results'}>
        <p className="mt-1 text-sm text-slate-600">Tek dersin metin tabanlı sonuç listesini, optik sonuç PDF’sini veya Excel dosyasını yükleyin. Soru bazında analiz için S1, S2, … sütunlarına D, Y veya B yazın. Branş sonuçları bu tarayıcıda kendi arşivine kaydedilir.</p>
        <form className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={async (event) => {
          event.preventDefault();
          if (!file || busy) return;
          const form = event.currentTarget;
          const formData = new FormData(form);
          const name = String(formData.get('examName') ?? '').trim() || file.name.replace(/\.[^.]+$/, '');
          const date = String(formData.get('examDate') ?? '');
          const options = {
            subject, questionCount, defaultClassroom: String(formData.get('defaultClassroom') ?? ''),
          };
          setBusy(true);
          setError('');
          setNotice('');
          try {
            if (!/\.(pdf|xlsx?|csv)$/i.test(file.name)) throw new Error('PDF, XLSX, XLS veya CSV dosyası seçin.');
            const source = await file.arrayBuffer();
            const id = await resultFileId(source, `branch_${subject}`);
            const parsed = /\.pdf$/i.test(file.name)
              ? await parseBranchPdf(source, options)
              : parseBranchExcel(source, options, file.name);
            const results = lowerGrade ? parsed.map(row => {
              const section = lowerGradeClass(row.classroom || options.defaultClassroom, lowerGrade);
              if (!section) throw new Error('Dosyadaki şubeler seçili sınıfla uyuşmuyor veya eksik. Hiçbir branş sonucu kaydedilmedi.');
              return { ...row, classroom: section };
            }) : parsed;
            const item: BranchExam = { id, name, date, subject, results };
            const result = await withUploadLock('branch', () => {
              const imported = importBranchExam(readArchive(), item);
              if (!imported.duplicate) updateArchive(current => importBranchExam(current, item).exams);
              return imported;
            });
            setExams(result.exams);
            if (result.duplicate) setNotice('Bu branş denemesi arşivde zaten kayıtlı.');
            setExamId(result.id);
            if (filter !== 'all') setFilter(subject);
            setClassroom('');
            setFile(null);
            form.reset();
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Branş sonuçları okunamadı.');
          } finally {
            setBusy(false);
          }
        }}>
          <label className="text-sm font-semibold">Ders
            <select value={subject} disabled={busy} className={field} onChange={(event) => {
              const value = event.target.value as SubjectKey;
              setSubject(value);
              setQuestionCount(lowerGrade ? 0 : SUBJECT_MAP[value].questionCount);
            }}>
              {SUBJECT_LIST.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Soru sayısı
            <input type="number" min={1} max={500} value={questionCount || ''} required className={field} disabled={busy}
              onChange={(event) => setQuestionCount(Number(event.target.value))} />
          </label>
          <label className="text-sm font-semibold">Sınav tarihi
            <input type="date" name="examDate" defaultValue={new Date().toLocaleDateString('en-CA')} required className={field} disabled={busy} />
          </label>
          <label className="text-sm font-semibold">Deneme adı
            <input name="examName" maxLength={160} placeholder="Boşsa dosya adı kullanılır" className={field} disabled={busy} />
          </label>
          <label className="text-sm font-semibold">Sınıf (isteğe bağlı)
            <input name="defaultClassroom" maxLength={30} placeholder={'Dosyada yoksa, ör. ' + (lowerGrade ?? 8) + '-B'} className={field} disabled={busy} />
          </label>
          <label className="text-sm font-semibold sm:col-span-2 lg:col-span-1">Sonuç dosyası
            <input type="file" accept=".pdf,.xlsx,.xls,.csv" className={`${field} overflow-hidden text-ellipsis whitespace-nowrap file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:font-semibold file:text-slate-700`} disabled={busy} required
              onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </label>
          <div className="grid grid-cols-2 gap-2 sm:col-span-2 sm:max-w-md lg:col-span-3">
            <button type="submit" disabled={busy || !file}
              className="branch-action bg-blue-700 text-white hover:bg-blue-800">
              <FileUp aria-hidden="true" className="size-4 shrink-0" /> {busy ? 'Okunuyor…' : 'Analiz et ve kaydet'}
            </button>
            <button type="button" onClick={() => downloadBranchTemplate(questionCount)} className="branch-action border-slate-300 bg-white text-blue-800 hover:bg-blue-50">
              <Download aria-hidden="true" className="size-4 shrink-0" /> Branş Excel şablonu
            </button>
          </div>
          {notice && <p role="status" className="text-sm font-medium text-slate-700 sm:col-span-2 lg:col-span-3">{notice}</p>}
          {error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 lg:col-span-3">{error}</p>}
        </form>
        </div>
        {opticalOpened && <div hidden={entry!=='optical'}>
          <Suspense fallback={<p className="text-sm text-slate-600">Optik okuyucu açılıyor…</p>}>
            <ZipGradeOpticalPanel active={entry==='optical'} grade={lowerGrade} busy={busy} archive={exams} onSave={saveOptical}/>
          </Suspense>
        </div>}
      </section>
      {exams.length > 0 && <div ref={historyRef} tabIndex={-1} className="scroll-mt-32" role="region" aria-label="Branş geçmişi">
        <BranchHistory lowerGrade={lowerGrade} exams={exams} filter={filter} onFilterChange={(value) => {
          setFilter(value);
          setClassroom('');
        }} />
      </div>}

      {exam && <section ref={reportRef} tabIndex={-1} aria-label="Branş denemesi sonuçları" className={panel+' scroll-mt-32'}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-full min-w-0 text-sm font-semibold sm:w-auto sm:flex-1">Branş arşivi
            <select value={exam.id} className={field} onChange={(event) => {
              setExamId(event.target.value);
              setClassroom('');
            }}>
              {filteredExams.map((item) => <option key={item.id} value={item.id}>{item.name} · {SUBJECT_MAP[item.subject].label} · {item.date}</option>)}
            </select>
          </label>
          {classrooms.length > 0 && <label className="w-full min-w-0 text-sm font-semibold sm:w-auto">Sınıf
            <select className={field} value={classroom} onChange={(event) => setClassroom(event.target.value)}>
              <option value="">Tümü</option>
              {classrooms.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>}
        </div>
        <h2 className="mt-4 font-semibold text-slate-900">{SUBJECT_MAP[exam.subject].label} · {exam.name}</h2>
        <ArchiveControls key={`archive:${exam.id}`} exam={exam} updateArchive={updateArchive} onChange={(next) => {
          setExams(next);
          const remaining = next.find((item) => item.id === exam.id);
          if (!remaining?.results.some((row) => row.classroom === classroom)) setClassroom('');
        }} />
        <BranchReport key={exam.id} allRows={exam.results} rows={results} exam={exam} exams={exams} lowerGrade={lowerGrade} onSaveOutcomes={(updated) => {
          const byId = new Map(updated.map(row => [branchStudentId(row), row]));
          setExams(updateArchive(current => current.map(item => item.id === exam.id ? {...item, results: item.results.map(row => {
            const incoming = byId.get(branchStudentId(row));
            return !row.outcomes?.length && incoming?.outcomes?.length ? {...row, outcomes: incoming.outcomes} : row;
          })} : item)));
        }} />
      </section>}
    </div>
  );
}
