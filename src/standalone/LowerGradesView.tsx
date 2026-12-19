import { applyGeneralOutcomeRows } from '../utils/outcomeFollowup';
import { lazy, useMemo, useState } from 'react';
import { useViewPreference } from '../hooks/useViewPreference';
import { AlertCircle, BarChart3, FolderArchive, GraduationCap, Trophy, Users } from 'lucide-react';
import { SchoolWeaknessView as Weakness, warmSchoolWeakness } from '../components/lazySchoolWeakness';
import { StudentCardsView } from '../components/StudentCardsView';
import type { UseCloudBackupResult } from '../hooks/useCloudBackup';
import type { ExamArchiveState, LowerGrade, LowerGradeArchive, ParsedExamBundle, StudentExamRecord } from '../types/exam';
import { buildAnalysisState } from '../utils/analytics';
import type { BranchExam } from '../utils/branchHistory';
import { addManualExamToStudent, deleteExamFromState, mergeExamBundle, renameExamInState } from '../utils/storage';
import { requireLowerGradeBundle } from './lowerGradeImport';
import { readLowerGrades } from './lowerGradeArchives';

const Branch = lazy(() => import('../components/BranchAnalysisView').then(m => ({default: m.BranchAnalysisView})));
const Detail = lazy(() => import('../components/StudentDetailView').then(m => ({default: m.StudentDetailView})));
const Overview = lazy(() => import('../components/OverviewView').then(m => ({default: m.OverviewView})));
const Archive = lazy(() => import('../components/ExamArchiveView').then(m => ({default: m.ExamArchiveView})));
const Leaderboard = lazy(() => import('../components/LeaderboardView').then(m => ({default: m.LeaderboardView})));
const Upload = lazy(() => import('../components/UploadModal').then(m => ({default: m.UploadModal})));

const tabs = [
  { id: 'cards', text: 'Öğrenci Kartları', Icon: Users },
  { id: 'rank', text: 'Sıralama', Icon: Trophy },
  { id: 'overview', text: 'Genel Bakış', Icon: BarChart3 },
  { id: 'archive', text: 'Deneme Arşivi', Icon: FolderArchive },
  { id: 'branch', text: 'Branş Analizi', Icon: GraduationCap },
  { id: 'weakness', text: 'Eksik Analizi', Icon: AlertCircle },
] as const;
const noBranches: BranchExam[] = [];

const tabIds = tabs.map(tab => tab.id);
type Props = {
  grade: LowerGrade;
  archive: LowerGradeArchive;
  cloud: UseCloudBackupResult;
  onChange: (archive: LowerGradeArchive) => boolean;
  uploadOpen: boolean;
  onOpenUpload: () => void;
  onCloseUpload: () => void;
};

export function LowerGradesView({ grade, archive, cloud, onChange, uploadOpen, onOpenUpload, onCloseUpload }: Props) {
  const [mode, setMode] = useViewPreference(`grade-${grade}-menu`, tabIds, 'cards');
  const [examId, setExamId] = useState('');
  const [studentId, setStudentId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const analysis = useMemo(() => buildAnalysisState(archive, grade), [archive, grade]);
  const nextExamOrder = useMemo(() => 1 + Math.max(0, ...archive.exams.map(e => e.examOrder)), [archive.exams]);
  const selectedStudent = analysis.students.find(student => student.id === studentId);

  function selectStudent(id: string) {
    setMode('cards');
    setStudentId(id);
    window.scrollTo({ top: 0 });
  }

  function freshest() {
    return readLowerGrades()[grade] ?? archive;
  }
  function commit(next: LowerGradeArchive, text: string) {
    if (!onChange(next)) {
      const error = 'Ara sınıf arşivi kaydedilemedi. Önceki kayıtlar korundu.';
      setMessage({ text: error, error: true });
      throw new Error(error);
    }
    setMessage({ text });
  }
  function edit(apply: (current: LowerGradeArchive) => ExamArchiveState, text: string) {
    try {
      const current = freshest();
      const next = apply(current);
      commit({ ...next, branchExams: current.branchExams }, text);
    } catch (reason) {
      setMessage({ text: reason instanceof Error ? reason.message : 'Değişiklik kaydedilemedi.', error: true });
    }
  }
  function updateBranchArchive(apply: (current: BranchExam[]) => BranchExam[]) {
    const current = freshest();
    const next = apply(current.branchExams ?? []);
    if (next !== current.branchExams) commit({ ...current, branchExams: next }, 'Branş arşivi güncellendi. Diğer sınıflar değişmedi.');
    return next;
  }

  function importBundles(bundles: ParsedExamBundle[], targetExamId?: string) {
    // Validate the entire batch before committing any file.
    bundles.forEach(bundle => requireLowerGradeBundle(bundle, grade));
    const current = freshest();
    if (targetExamId && !current.exams.some(exam => exam.id === targetExamId)) throw new Error('Birleştirilecek deneme arşivde bulunamadı.');
    let state: ExamArchiveState = current;
    let totalRecords = 0, matchedCount = 0, newStudentsCount = 0;
    for (const bundle of bundles) {
      const result = mergeExamBundle(state, bundle, targetExamId);
      state = result.nextState;
      totalRecords += bundle.records.length;
      matchedCount += result.matchedCount;
      newStudentsCount += result.newStudentsCount;
    }
    commit({ ...state, branchExams: current.branchExams }, 'Sonuçlar yalnızca ' + grade + '. sınıf arşivine işlendi. Ortak arşiv için Buluta Yedekle’yi seçin.');
    setExamId(targetExamId || '');
    setStudentId(null);
    return { totalRecords, matchedCount, newStudentsCount, examCount: bundles.length };
  }

  function addManual(studentId: string, record: StudentExamRecord) {
    edit(current => {
      if (!current.students.some(s => s.id === studentId)) throw new Error('Öğrenci seçili sınıf arşivinde bulunamadı.');
      const next = addManualExamToStudent(current, studentId, record);
      return { ...next, exams: next.exams.map(exam => exam.id === record.examId && !current.exams[0]?.schoolName
        ? { ...exam, schoolName: grade + '. Sınıf Deneme Arşivi' } : exam) };
    }, 'Elle girilen sonuç yalnızca seçili sınıfa eklendi.');
  }

  return <section className="min-w-0 space-y-5" aria-label={grade + '. sınıf deneme analizi'}>
    <header className="no-print">
      <p className="text-xs font-bold uppercase tracking-wide text-blue-700">Ara Sınıflar</p>
      <h1 className="text-2xl font-extrabold text-slate-950">{grade}. Sınıf Deneme Analizi</h1>
      <p className="mt-1 text-sm text-slate-600">Varsayılan sıralama toplam nete göre yapılır. Puan, sonuçta bildirilmişse gösterilir.</p>
    </header>
    {message && <p role={message.error ? 'alert' : 'status'} className={'no-print rounded-xl border px-4 py-3 text-sm ' + (message.error
      ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-blue-200 bg-blue-50 text-blue-950')}>{message.text}</p>}
    <nav className="no-print grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Ara sınıf bölümleri">
      {tabs.map(({ id, text, Icon }) => <button key={id} type="button" aria-pressed={mode === id}
        className={'deneme-button inline-flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-sm font-semibold transition-colors ' + (mode === id ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-blue-50')}
        onPointerEnter={id === 'weakness' ? warmSchoolWeakness : undefined}
        onFocus={id === 'weakness' ? warmSchoolWeakness : undefined}
        onClick={() => { setMode(id); setStudentId(null); }}><Icon aria-hidden="true" className="size-4" />{text}</button>)}
    </nav>
    {mode === 'cards' && (selectedStudent
      ? <Detail key={selectedStudent.id} lowerGrade={grade} student={selectedStudent} nextExamOrder={nextExamOrder}
          onBack={() => setStudentId(null)} onOpenUpload={onOpenUpload} onAddManualExam={addManual} />
      : <StudentCardsView key={examId} archive={archive} lowerGrade={grade} exams={analysis.exams} students={analysis.students}
          initialExamId={examId} onSelectStudent={selectStudent} onOpenUpload={onOpenUpload} />)}
    {mode === 'rank' && <Leaderboard lowerGrade={grade} state={analysis} archive={archive} onSelectStudent={selectStudent} onOpenUpload={onOpenUpload} />}
    {mode === 'overview' && <Overview lowerGrade={grade} state={analysis} onSelectStudent={selectStudent} onOpenUpload={onOpenUpload} />}
    {mode === 'weakness' && <Weakness lowerGrade={grade} state={analysis} onSelectStudent={selectStudent} onSaveOutcomes={({examId,subject,rows,map})=>{
      const previous=freshest();
      const result=applyGeneralOutcomeRows(previous,examId,subject,rows,map);
      if(result.changed && !onChange({...previous,...result.next})) throw new Error('Kazanımlar kaydedilemedi; önceki arşiv korundu.');
      return result;
    }} />}
    {mode === 'branch' && <Branch scope={{ grade, exams: archive.branchExams ?? noBranches, update: updateBranchArchive }} />}
    {mode === 'archive' && <Archive lowerGrade={grade} state={analysis} archive={archive} cloud={cloud} onOpenUpload={onOpenUpload}
      onOpenExam={id => { setExamId(id); setMode('cards'); }}
      onDeleteExam={id => edit(current => deleteExamFromState(current, id), 'Deneme yalnızca bu sınıfın arşivinden kaldırıldı.')}
      onRenameExam={(id, name) => edit(current => renameExamInState(current, id, name), 'Deneme adı güncellendi.')}
      onApplySessionCorrection={next => edit(() => next, 'Mükerrer kartlar yalnızca bu sınıfta birleştirildi.')} />}
    {uploadOpen && <Upload isOpen onClose={onCloseUpload} lowerGrade={grade} existingExams={archive.exams}
      nextExamOrder={nextExamOrder} onBundlesParsed={importBundles} />}
  </section>;
}
