import type { BranchExam } from './utils/branchHistory';
import { BranchAnalysisView } from './components/BranchAnalysisView';
import React, { useCallback, useMemo, useState } from 'react';
import {
  FileUp,
  ScanLine,
  GraduationCap,
  Users,
  BarChart3,
  FolderArchive,
  AlertCircle,
  Loader2,
  X,
  Trophy,
} from 'lucide-react';
import { ExamArchiveState, ParsedExamBundle, StudentExamRecord } from './types/exam';
import { buildAnalysisState } from './utils/analytics';
import { parseExamPdf } from './utils/pdfParser';
import {
  addManualExamToStudent,
  deleteExamFromState,
  EMPTY_ARCHIVE_STATE,
  loadArchiveState,
  mergeExamBundle,
  renameExamInState,
  saveArchiveState,
} from './utils/storage';
import { StudentCardsView } from './components/StudentCardsView';
import { StudentDetailView } from './components/StudentDetailView';
import { OverviewView } from './components/OverviewView';
import { ExamArchiveView } from './components/ExamArchiveView';
import { SchoolWeaknessView } from './components/SchoolWeaknessView';
import { UploadModal } from './components/UploadModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { CloudBackupControl } from './components/CloudBackupControl';
import { LeaderboardView } from './components/LeaderboardView';
import { useCloudBackup } from './hooks/useCloudBackup';

const ExamScanDialog = React.lazy(() => import('./components/ExamScanDialog').then(module => ({ default: module.ExamScanDialog })));

type NavTab = 'students' | 'leaderboard' | 'overview' | 'archive' | 'weaknesses' | 'branch';

const BUNDLED_SAMPLE_PDF_URL =
  '/assets/aistudio/zekiayvenli-8s_n_f-i_leyenzeka-1denme-toplu_a3d32d85.pdf';
const BUNDLED_SAMPLE_FILE_NAME = 'zekiayvenli-8sınıf-işleyenzeka-1denme-toplu.pdf';

export default function App() {
  const [archive, setArchive] = useState<ExamArchiveState>(() => {
    return loadArchiveState() ?? EMPTY_ARCHIVE_STATE;
  });
  const [activeTab, setActiveTab] = useState<NavTab>('students');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [scan, setScan] = useState({ loaded: false, open: false });

  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [sampleProgress, setSampleProgress] = useState<{ cur: number; total: number } | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);

  const persistAndSet = useCallback((next: ExamArchiveState) => {
    setArchive(next);
    const saved = saveArchiveState(next);
    if (!saved.ok && saved.error) {
      setBannerMessage({ type: 'error', text: saved.error });
    }
  }, []);

  const cloud = useCloudBackup(archive, persistAndSet, setBannerMessage);
  const { queueNewExams } = cloud;

  const saveNewExams = useCallback((next: ExamArchiveState) => {
    const previousIds = new Set(archive.exams.map((exam) => exam.id));
    const newIds = next.exams
      .filter((exam) => !exam.isSample && !previousIds.has(exam.id))
      .map((exam) => exam.id);
    persistAndSet(next);
    queueNewExams(next, newIds);
  }, [archive.exams, persistAndSet, queueNewExams]);

  const loadBundledSamplePdf = useCallback(async () => {
    setIsLoadingSample(true);
    setSampleProgress({ cur: 0, total: 120 });
    try {
      const res = await fetch(BUNDLED_SAMPLE_PDF_URL);
      if (!res.ok) {
        throw new Error('Örnek PDF dosyası yüklenemedi.');
      }
      const buffer = await res.arrayBuffer();
      const bundle = await parseExamPdf(buffer, BUNDLED_SAMPLE_FILE_NAME, {
        examOrder: 1,
        isSample: true,
        onProgress: (cur, total) => setSampleProgress({ cur, total }),
      });

      setArchive((prev) => {
        // Avoid duplicating the bundled exam if already present with exact same name & sample flag
        const filteredPrev = prev;
        const alreadyLoaded = filteredPrev.exams.find(
          (e) => e.isSample && e.fileName === BUNDLED_SAMPLE_FILE_NAME
        );
        const base = alreadyLoaded ? deleteExamFromState(filteredPrev, alreadyLoaded.id) : filteredPrev;
        const { nextState } = mergeExamBundle(base, bundle);
        saveArchiveState(nextState);
        return nextState;
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Yüklü örnek PDF okunurken bir sorun oluştu.',
      });
    } finally {
      setIsLoadingSample(false);
      setSampleProgress(null);
    }
  }, []);

  // Empty archives stay empty. Sample PDF import is an explicit user action.

  const nextExamOrder = useMemo(() => {
    if (archive.exams.length === 0) return 1;
    return Math.max(...archive.exams.map((e) => e.examOrder)) + 1;
  }, [archive.exams]);

  const analysis = useMemo(() => buildAnalysisState(archive), [archive]);

  const selectedStudent = useMemo(() => {
    if (!selectedStudentId) return null;
    return analysis.students.find((s) => s.id === selectedStudentId) ?? null;
  }, [analysis.students, selectedStudentId]);

  const handleBundlesParsed = useCallback(
    (bundles: ParsedExamBundle[], targetExamId?: string) => {
      let current = archive;
      let totalRecords = 0;
      let totalMatched = 0;
      let totalNew = 0;

      for (const b of bundles) {
        const res = mergeExamBundle(current, b, targetExamId);
        current = res.nextState;
        totalRecords += b.records.length;
        totalMatched += res.matchedCount;
        totalNew += res.newStudentsCount;
      }

      saveNewExams(current);
      if (targetExamId) queueNewExams(current, [targetExamId]);
      return {
        totalRecords,
        matchedCount: totalMatched,
        newStudentsCount: totalNew,
        examCount: bundles.length,
      };
    },
    [archive, saveNewExams, queueNewExams]
  );

  const handleDeleteExam = useCallback(
    (examId: string) => {
      const next = deleteExamFromState(archive, examId);
      persistAndSet(next);
      if (selectedStudentId && !next.students.some((s) => s.id === selectedStudentId)) {
        setSelectedStudentId(null);
      }
    },
    [archive, persistAndSet, selectedStudentId]
  );

  const handleRenameExam = useCallback(
    (examId: string, newName: string) => {
      const next = renameExamInState(archive, examId, newName);
      persistAndSet(next);
    },
    [archive, persistAndSet]
  );

  const handleAddManualExam = useCallback(
    (studentId: string, record: StudentExamRecord) => {
      const next = addManualExamToStudent(archive, studentId, record);
      saveNewExams(next);
      setBannerMessage({
        type: 'info',
        text: `"${record.examName}" denemesi öğrenci arşivine eklendi ve karşılaştırmalar güncellendi.`,
      });
    },
    [archive, saveNewExams]
  );

  const handleImportJson = useCallback(
    async (imported: ExamArchiveState, branches?: BranchExam[]) => {
      if (!cloud.user?.emailVerified) {
        setBannerMessage({ type: 'error', text: 'JSON dosyasını ortak buluta yüklemek için önce Google hesabınızla giriş yapın. Arşiv değiştirilmedi.' });
        return;
      }
      if (await cloud.backupNow({ archive: imported, branches })) {
        setSelectedStudentId(null);
        setBannerMessage({ type: 'info', text: `JSON yedeği cihazda ve ortak bulutta güncellendi (${imported.exams.length} deneme, ${imported.students.length} öğrenci).` });
      }
    },
    [cloud.user, cloud.backupNow]
  );

  const handleSelectStudent = (studentId: string) => {
    setSelectedStudentId(studentId);
    setActiveTab('students');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'students', label: 'Öğrenci Kartları', icon: <Users className="h-4 w-4" /> },
    { id: 'leaderboard', label: 'Sıralama', icon: <Trophy className="h-4 w-4" /> },
    { id: 'overview', label: 'Genel Bakış', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'archive', label: 'Deneme Arşivi', icon: <FolderArchive className="h-4 w-4" /> },
    { id: 'branch', label: 'Branş Analizi', icon: <GraduationCap className="h-4 w-4" /> },
    { id: 'weaknesses', label: 'Eksik Analizi', icon: <AlertCircle className="h-4 w-4" /> },
  ];

  const schoolLabel = archive.exams[0]?.schoolName;

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Clean 3-Zone Top Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:gap-4 sm:px-6 lg:px-8">
          {/* Zone 1: Brand */}
          <button
            type="button"
            onClick={() => {
              setSelectedStudentId(null);
              setActiveTab('students');
            }}
            className="flex min-w-0 items-center gap-2 text-left sm:gap-2.5"
          >
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white sm:size-9">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <div className="font-display text-xs font-extrabold tracking-tight text-slate-900 sm:whitespace-nowrap sm:text-sm">
                LGS Deneme Analiz
              </div>
              <div className="hidden max-w-[200px] truncate text-[11px] font-medium text-slate-500 xl:block">
                {schoolLabel || '8. Sınıf Öğrenci Takip Arşivi'}
              </div>
            </div>
          </button>

          {/* Zone 2: Navigation */}
          <nav className="hidden items-center gap-1 xl:flex" aria-label="Ana menü">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id !== 'students') setSelectedStudentId(null);
                  }}
                  className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Actions (Cloud Backup + PWA Install + Primary Upload CTA) */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <CloudBackupControl
              cloud={cloud}
              examCount={archive.exams.length}
              studentCount={archive.students.length}
            />
            <PWAInstallButton />
            <button type="button"
              onClick={() => setScan({ loaded: true, open: true })}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-200 px-2 sm:w-auto py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50 sm:px-3">
              <ScanLine className="size-4" />
              <span className="hidden sm:inline">Fotoğraftan PDF</span>
              <span className="sr-only">Tara</span>
            </button>
            <button
              type="button"
              onClick={() => setIsUploadOpen(true)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-1 sm:gap-2 whitespace-nowrap rounded-lg bg-blue-700 px-2 sm:w-auto sm:px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
            >
              <FileUp className="h-4 w-4" />
              <span className="hidden sm:inline">PDF / Excel Yükle</span>
              <span className="sr-only">Yükle</span>
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <div className="mx-auto grid max-w-7xl grid-cols-3 sm:grid-cols-6 gap-1 border-t border-slate-100 px-1.5 py-2 sm:px-6 xl:hidden">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'students') setSelectedStudentId(null);
                }}
                className={`flex min-h-12 min-w-0 flex-col items-center gap-1 rounded-lg px-0.5 py-1.5 text-[10px] font-semibold leading-tight sm:justify-center sm:text-xs ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="max-w-full text-center">{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {/* Optional Feedback Banner */}
        {bannerMessage && (
          <div
            className={`no-print mb-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
              bannerMessage.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-blue-200 bg-blue-50 text-blue-900'
            }`}
          >
            <span>{bannerMessage.text}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="rounded p-1 hover:bg-black/5"
              aria-label="Bildirimi kapat"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Initial Sample PDF Parsing State */}
        {isLoadingSample && archive.students.length === 0 ? (
          <div className="mx-auto my-12 max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-blue-700" />
            <h2 className="mt-4 text-base font-bold text-slate-900">
              Deneme Sonuç PDF&apos;i Analiz Ediliyor
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Tüm öğrencilerin ders bazlı doğru, yanlış, boş, net ve kazanım sonuçları okunuyor...
            </p>
            {sampleProgress && sampleProgress.total > 0 && (
              <div className="mt-5">
                <div className="mb-1.5 flex justify-between font-mono text-xs text-slate-600 tabular-nums">
                  <span>
                    Sayfa {sampleProgress.cur} / {sampleProgress.total}
                  </span>
                  <span>
                    %{Math.round((sampleProgress.cur / sampleProgress.total) * 100)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-blue-700 transition-all duration-150"
                    style={{
                      width: `${Math.round((sampleProgress.cur / sampleProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        ) : activeTab === 'students' && selectedStudent ? (
          <StudentDetailView
            student={selectedStudent}
            nextExamOrder={nextExamOrder}
            onBack={() => setSelectedStudentId(null)}
            onAddManualExam={handleAddManualExam}
            onOpenUpload={() => setIsUploadOpen(true)}
          />
        ) : activeTab === 'students' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">Öğrenci Kartları</h1>
                <p className="text-xs text-slate-500 tabular-nums">
                  Üstten deneme seçerek her sınavın öğrenci kartlarını ayrı ayrı görüntüleyin; kartlara tıklayarak satır satır arşiv ve kazanım analizine ulaşın.
                </p>
              </div>
            </div>
            <StudentCardsView
              exams={analysis.exams}
              students={analysis.students}
              onSelectStudent={handleSelectStudent}
              onOpenUpload={() => setIsUploadOpen(true)}
            />
          </div>
        ) : activeTab === 'leaderboard' ? (
          <LeaderboardView
            state={analysis}
            onSelectStudent={handleSelectStudent}
            onOpenUpload={() => setIsUploadOpen(true)}
          />
        ) : activeTab === 'overview' ? (
          <OverviewView
            state={analysis}
            onSelectStudent={handleSelectStudent}
            onOpenUpload={() => setIsUploadOpen(true)}
          />
        ) : activeTab === 'branch' ? (
          <BranchAnalysisView />
        ) : activeTab === 'archive' ? (
          <ExamArchiveView
            state={analysis}
            cloud={cloud}
            onOpenUpload={() => setIsUploadOpen(true)}
            onDeleteExam={handleDeleteExam}
            onRenameExam={handleRenameExam}
            onImportJson={handleImportJson}
            onReloadSamplePdf={loadBundledSamplePdf}
            isLoadingSample={isLoadingSample}
          />
        ) : (
          <SchoolWeaknessView state={analysis} onSelectStudent={handleSelectStudent} />
        )}
      </main>

      <footer className="mt-auto border-t border-slate-200/80 bg-white/70 py-4 text-center">
        <p className="font-mono text-xs font-medium tracking-wide text-slate-500">
          by_ahmedozdemir
        </p>
      </footer>

      <UploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        onBundlesParsed={handleBundlesParsed}
        existingExams={archive.exams}
        nextExamOrder={nextExamOrder}
        onReloadSamplePdf={loadBundledSamplePdf}
        isLoadingSample={isLoadingSample}
      />
      {scan.loaded && <React.Suspense fallback={null}>
        <ExamScanDialog open={scan.open} onClose={() => setScan({ loaded: true, open: false })} />
      </React.Suspense>}
      <OfflineIndicator />
    </div>
  );
}
