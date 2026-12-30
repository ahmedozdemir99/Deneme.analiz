import { applyGeneralOutcomeRows } from './utils/outcomeFollowup';
import { applySessionNumberCorrection, findSessionNumberCorrections } from './utils/splitSessions';
import type { BranchExam } from './utils/branchHistory';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  ShieldCheck,
} from 'lucide-react';
import { ExamArchiveState, LowerGrade, LowerGradeArchive, ParsedExamBundle, StudentExamRecord } from './types/exam';
import { buildAnalysisState } from './utils/analytics';
import { applyLocalGrades, LOWER_GRADES, replaceGradeLocally, scopedGrade, writeScopedArchives } from './standalone/lowerGradeArchives';
import {
  addManualExamToStudent,
  deleteExamFromState,
  EMPTY_ARCHIVE_STATE,
  loadArchiveState,
  mergeExamBundle,
  renameExamInState,
} from './utils/storage';
import { SchoolWeaknessView, warmSchoolWeakness } from './components/lazySchoolWeakness';
import { StudentCardsView } from './components/StudentCardsView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { CloudBackupControl } from './components/CloudBackupControl';
import { useCloudBackup } from './hooks/useCloudBackup';
import { useViewPreference } from './hooks/useViewPreference';
import type { LowerGradeMenu } from './standalone/LowerGradesView';
import { CloudRestoreConfirmation } from './components/CloudRestoreConfirmation';
import { administratorEmail, readDenemeAccess, watchDenemeProfileRole } from './studentAccess';

// Keep charting, import parsers and account-specific UI out of the sign-in bundle.
const BranchAnalysisView = React.lazy(() => import('./components/BranchAnalysisView').then(module => ({ default: module.BranchAnalysisView })));
const StudentDetailView = React.lazy(() => import('./components/StudentDetailView').then(module => ({ default: module.StudentDetailView })));
const OverviewView = React.lazy(() => import('./components/OverviewView').then(module => ({ default: module.OverviewView })));
const ExamArchiveView = React.lazy(() => import('./components/ExamArchiveView').then(module => ({ default: module.ExamArchiveView })));
const UploadModal = React.lazy(() => import('./components/UploadModal').then(module => ({ default: module.UploadModal })));
const LeaderboardView = React.lazy(() => import('./components/LeaderboardView').then(module => ({ default: module.LeaderboardView })));
const TeacherApprovals = React.lazy(() => import('./TeacherApprovals').then(module => ({ default: module.TeacherApprovals })));
const LowerGradesView = React.lazy(() => import('./standalone/LowerGradesView').then(module => ({ default: module.LowerGradesView })));
const ExamScanDialog = React.lazy(() => import('./components/ExamScanDialog').then(module => ({ default: module.ExamScanDialog })));

function ScreenLoading() {
  return <p role="status" className="mx-auto my-8 w-fit text-sm text-slate-600">
    <Loader2 className="mr-2 inline size-4 animate-spin" aria-hidden="true" />Bölüm hazırlanıyor…
  </p>;
}

function OpeningWorkspace() {
  return (
    <main data-workspace-loading className="min-h-dvh bg-slate-50" aria-busy="true">
      <p role="status" className="sr-only">Uygulama açılıyor.</p>
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-4 sm:px-6">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-blue-700 text-white">
            <GraduationCap className="size-5" aria-hidden="true" />
          </span>
          <h1 className="text-base font-bold text-slate-900">LGS Deneme Analiz</h1>
        </div>
        <div aria-hidden="true" className="mx-auto grid max-w-7xl grid-cols-3 gap-2 px-4 pb-3 sm:grid-cols-6 sm:px-6">
          {Array.from({ length: 6 }, (_, index) => <span key={index} className="h-10 rounded-lg bg-slate-100 motion-safe:animate-pulse" />)}
        </div>
      </div>
      <div aria-hidden="true" className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6">
        <div className="h-28 rounded-xl border border-slate-200 bg-white motion-safe:animate-pulse" />
        <div className="h-40 rounded-xl border border-slate-200 bg-white motion-safe:animate-pulse" />
      </div>
    </main>
  );
}

type AccountAccess = Awaited<ReturnType<typeof readDenemeAccess>> | { role: 'error'; message: string };
const navTabs = ['students', 'leaderboard', 'overview', 'archive', 'weaknesses', 'branch', 'approvals'] as const;
type NavTab = typeof navTabs[number];
const lowerModes = ['cards', 'rank', 'overview', 'archive', 'branch', 'weakness'] as const satisfies readonly LowerGradeMenu[];
const lowerModeByNav: Record<Exclude<NavTab, 'approvals'>, LowerGradeMenu> = {
  students: 'cards', leaderboard: 'rank', overview: 'overview', archive: 'archive', branch: 'branch', weaknesses: 'weakness',
};
const gradeViews = { '5': 5, '6': 6, '7': 7, '8': 8 } as const;
const gradeChoices = ['5', '6', '7', '8'] as const;

export default function App() {
  const [archive, setArchive] = useState<ExamArchiveState>(() => {
    const state = loadArchiveState() ?? EMPTY_ARCHIVE_STATE;
    try { return applyLocalGrades(state); } catch { return state; }
  });
  const [gradeView, setGradeView] = useViewPreference('grade', gradeChoices, '8');
  const grade = gradeViews[gradeView];
  const [gradeMenuOpen, setGradeMenuOpen] = useState(false);
  const [requestedTab, setActiveTab] = useViewPreference('main-menu', navTabs, 'students');
  const lower5 = useViewPreference('grade-5-menu', lowerModes, 'cards');
  const lower6 = useViewPreference('grade-6-menu', lowerModes, 'cards');
  const lower7 = useViewPreference('grade-7-menu', lowerModes, 'cards');
  const [lowerMode, setLowerMode] = grade === 5 ? lower5 : grade === 6 ? lower6 : lower7;
  const [lowerStudentId, setLowerStudentId] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [upload, setUpload] = useState({ loaded: false, open: false });
  const setIsUploadOpen = useCallback((open: boolean) => setUpload(previous => ({ loaded: previous.loaded || open, open })), []);
  const [scan, setScan] = useState({ loaded: false, open: false });

  const [bannerMessage, setBannerMessage] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);

  const persistAndSet = useCallback((next: ExamArchiveState, branches?: BranchExam[]) => {
    try {
      const joined = applyLocalGrades(next);
      writeScopedArchives(joined, branches);
      setArchive(joined);
      return true;
    } catch {
      setBannerMessage({ type: 'error', text: 'Cihaz arşivi kaydedilemedi. Mevcut arşiv korunuyor.' });
      return false;
    }
  }, []);

  const cloud = useCloudBackup(archive, persistAndSet, setBannerMessage);
  const { queueNewExams } = cloud;
  const user = cloud.user;
  const googleUser = user?.emailVerified && user.providerData.some(provider => provider.providerId === 'google.com')
    ? user : null;
  const [access, setAccess] = useState<(AccountAccess & { uid: string }) | null>(null);
  const [accessRevision, setAccessRevision] = useState(0);
  const role = googleUser && access?.uid === googleUser.uid ? access.role : undefined;
  const { restorePreview, answerRestorePreview } = cloud;

  useEffect(() => {
    if (restorePreview && (role === 'student' || role === 'error' || !googleUser)) answerRestorePreview(false);
  }, [answerRestorePreview, googleUser, restorePreview, role]);

  const canManageAccounts = role === 'admin' && googleUser?.email === administratorEmail;
  const activeTab = requestedTab === 'approvals' && !canManageAccounts ? 'students' : requestedTab;

  const refreshAccess = useCallback(() => {
    setAccess(null);
    setAccessRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    setAccess(null);
    if (!googleUser) return;
    let active = true;
    readDenemeAccess(googleUser).then(
      (result) => { if (active) setAccess({ uid: googleUser.uid, ...result }); },
      (error: unknown) => {
        if (!active) return;
        const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
        const message = code.endsWith('permission-denied')
          ? 'Bu Google hesabının öğretmen yetkisi okunamadı. Onay verilen Google hesabıyla giriş yaptığınızı kontrol edin.'
          : code.endsWith('resource-exhausted')
            ? 'Firebase kullanım sınırına ulaştığı için hesap yetkisi şu an kontrol edilemiyor. Sonra yeniden deneyin.'
            : 'Hesap yetkisi doğrulanamadı. Bağlantınızı kontrol edip yeniden deneyin.';
        setAccess({ uid: googleUser.uid, role: 'error', message });
      },
    );
    return () => { active = false; };
  }, [googleUser, accessRevision]);

  useEffect(() => {
    if (!googleUser || access?.uid !== googleUser.uid || !('profileRole' in access)) return;
    return watchDenemeProfileRole(googleUser.uid, (profileRole) => {
      if (profileRole !== access.profileRole) refreshAccess();
    });
  }, [googleUser, access, refreshAccess]);

  const saveNewExams = useCallback((next: ExamArchiveState) => {
    const previousIds = new Set(archive.exams.map((exam) => exam.id));
    const newIds = next.exams
      .filter((exam) => !exam.isSample && !previousIds.has(exam.id))
      .map((exam) => exam.id);
    if (persistAndSet(next)) queueNewExams(applyLocalGrades(next), newIds);
  }, [archive.exams, persistAndSet, queueNewExams]);

  const nextExamOrder = useMemo(() => {
    if (archive.exams.length === 0) return 1;
    return Math.max(...archive.exams.map((e) => e.examOrder)) + 1;
  }, [archive.exams]);

  const canViewArchive = role === 'teacher' || role === 'admin';
  useEffect(() => {
    if (!canViewArchive) return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warmSchoolWeakness, { timeout: 2500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warmSchoolWeakness, 1000);
    return () => window.clearTimeout(id);
  }, [canViewArchive]);
  const analysis = useMemo(
    () => canViewArchive ? buildAnalysisState(archive) : EMPTY_ARCHIVE_STATE,
    [archive, canViewArchive],
  );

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
        // Different numbers may be combined only for this import, after an exact
        // name/class match and when a single number has an older exam history.
        const importing = targetExamId ?? b.examMeta.id;
        for (const candidate of findSessionNumberCorrections(current)) {
          if (candidate.examId === importing && candidate.verified) {
            current = applySessionNumberCorrection(current, importing, candidate.keep.id, candidate.source.id);
          }
        }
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
      }
    },
    [cloud.user, cloud.backupNow]
  );

  const restoreFileLocally = (incoming: ExamArchiveState, branches?: BranchExam[]) => {
    if (!window.confirm('JSON yedeğindeki kayıtlar yalnızca bu cihaza geri yüklenecek. Yedekte bulunmayan sınıflar korunacak. Devam edilsin mi?')) return;
    const gradeOnly = !incoming.exams.length && !incoming.students.length && Object.keys(incoming.lowerGrades ?? {}).length > 0;
    const result = gradeOnly ? { ...incoming, exams: archive.exams, students: archive.students } : incoming;
    if (!persistAndSet(result, gradeOnly && !branches?.length ? undefined : branches)) return;
    setSelectedStudentId(null);
    setBannerMessage({ type: 'info', text: 'Dosya yedeği cihaza geri yüklendi. Bulutta değişiklik yapılmadı.' });
  };

  const changeGrade = (next: LowerGrade | 8) => {
    setGradeView(`${next}`);
    setGradeMenuOpen(false);
    setIsUploadOpen(false);
    setSelectedStudentId(null);
    setLowerStudentId(null);
    setActiveTab('students');
  };

  const saveLowerGrade = (next: LowerGradeArchive) => {
    if (grade === 8) return false;
    try {
      const previous = applyLocalGrades(archive);
      const lowerGrades = replaceGradeLocally(previous.lowerGrades ?? {}, grade, next);
      const nextState = { ...previous, lowerGrades };
      setArchive(nextState);
      queueNewExams(nextState, ['lower-grade-' + grade]);
      return true;
    } catch (error) {
      setBannerMessage({ type: 'error', text: error instanceof Error ? error.message : 'Ara sınıf arşivi kaydedilemedi.' });
      return false;
    }
  };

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
  const showApprovals = grade === 8 && canManageAccounts;
  if (showApprovals) {
    navItems.push({ id: 'approvals', label: 'Öğretmen Onayları', icon: <ShieldCheck className="h-4 w-4" /> });
  }

  if (!cloud.authReady || (googleUser && !role)) return <OpeningWorkspace />;

  if (!googleUser) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-8">
        <section className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm" aria-labelledby="sign-in-title">
          <GraduationCap className="mx-auto size-9 text-blue-700" aria-hidden="true" />
          <h1 id="sign-in-title" className="mt-3 text-xl font-bold text-slate-900">LGS Deneme Analiz</h1>
          <p className="mt-2 text-sm text-slate-600">Öğretmen ve yöneticiler Google hesabıyla giriş yapabilir.</p>
          <button type="button" disabled={cloud.isSigningIn} onClick={() => void cloud.signInWithGoogle()}
            className="mt-5 min-h-11 w-full rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
            {cloud.isSigningIn ? 'Google açılıyor…' : 'Google ile Giriş Yap'}
          </button>
          {cloud.errorMessage && <p role="alert" className="mt-3 text-sm text-red-700">{cloud.errorMessage}</p>}
          {cloud.errorMessage && !cloud.isInIframe && (
            <button type="button" disabled={cloud.isSigningIn} onClick={() => void cloud.signInWithGoogleRedirect()}
              className="mt-2 min-h-11 px-2 text-sm font-medium text-blue-700 underline disabled:opacity-60">
              Yönlendirme ile Giriş Yap
            </button>
          )}
        </section>
      </main>
    );
  }

  if (role === 'error') {
    return (
      <main className="mx-4 mt-12 space-y-4 rounded-xl border bg-white p-5 text-center text-sm sm:mx-auto sm:max-w-sm">
      <p role="alert">{access?.role === 'error' ? access.message : 'Hesap yetkisi doğrulanamadı.'}</p>
      {googleUser.email && <p className="break-all text-xs text-slate-600">Açık Google hesabı: {googleUser.email}</p>}
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={refreshAccess} className="min-h-11 rounded-lg border px-3 py-2">Yeniden dene</button>
        <button type="button" onClick={() => void cloud.signOutFromCloud()} className="min-h-11 rounded-lg border px-3 py-2">Çıkış yap</button>
      </div>
      </main>
    );
  }
  if (role === 'student') {
    return (
      <main className="mx-4 mt-12 space-y-3 rounded-xl border bg-white p-5 text-center text-sm sm:mx-auto sm:max-w-sm">
        <h1 className="text-lg font-bold">Yalnızca öğretmen erişimi</h1>
        <p>Öğrenci sonuçları bu uygulamada görüntülenmez. Öğretmeniniz sonucu PDF veya çıktı olarak paylaşabilir.</p>
        <p className="text-slate-600">Öğretmenseniz yöneticiden onay isteyin.</p>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={refreshAccess} className="min-h-11 rounded-lg border px-3 py-2">Onayı kontrol et</button>
          <button type="button" onClick={() => void cloud.signOutFromCloud()} className="min-h-11 rounded-lg border px-3 py-2">Çıkış yap</button>
        </div>
      </main>
    );
  }

  const schoolLabel = archive.exams[0]?.schoolName;

  const uploadLabel = grade === 8 ? 'PDF / Excel Yükle' : `${grade}. Sınıfa Deneme Yükle`;

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* On phones only the menu stays pinned; the tools scroll out naturally. */}
      <div className="no-print contents sm:sticky sm:top-0 sm:z-30 sm:block sm:border-b sm:border-slate-200 sm:bg-white/95 sm:backdrop-blur-xs">
        <header className="relative z-40 bg-white sm:bg-transparent">
          <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:gap-4 sm:px-6 lg:px-8">
            {/* Zone 1: Brand */}
            <button
              type="button"
              onClick={() => {
                changeGrade(8);
              }}
              className="flex min-w-0 items-center gap-2 text-left sm:gap-2.5"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white sm:size-9">
                <GraduationCap className="h-5 w-5" />
              </div>
              <div className="min-w-0 leading-tight">
                <div className="font-display text-xs font-extrabold tracking-tight text-slate-900 sm:text-sm">
                  LGS Deneme Analiz
                </div>
                <div className="hidden wrap-break-word text-[11px] font-medium text-slate-500 md:block">
                  {schoolLabel || '8. Sınıf Öğrenci Takip Arşivi'}
                </div>
              </div>
            </button>

            {/* Actions (Cloud Backup + PWA Install + Primary Upload CTA) */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <CloudBackupControl
                cloud={cloud}
                examCount={archive.exams.length + Object.values(archive.lowerGrades ?? {}).reduce((sum, item) => sum + item.exams.length, 0)}
                studentCount={archive.students.length + Object.values(archive.lowerGrades ?? {}).reduce((sum, item) => sum + item.students.length, 0)}
                archive={archive}
                canExportSummary={!!googleUser && (role === 'teacher' || role === 'admin')}
              />
              <PWAInstallButton />
              <button type="button"
                onClick={() => setScan({ loaded: true, open: true })}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-200 px-2 sm:w-auto py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50 sm:px-3">
                <ScanLine className="size-4" />
                <span className="hidden sm:inline">Belge Tara</span>
                <span className="sr-only">Tara</span>
              </button>
              <button
                type="button"
                onClick={() => setIsUploadOpen(true)}
                aria-label={uploadLabel}
                title={uploadLabel}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1 sm:gap-2 whitespace-nowrap rounded-lg bg-blue-700 px-2 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
              >
                <FileUp className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mx-auto max-w-7xl px-3 pb-2 sm:px-6 lg:px-8">
            <div className="relative inline-block">
              <button type="button" aria-expanded={gradeMenuOpen} aria-controls="lower-grade-menu"
                onClick={() => setGradeMenuOpen(open => !open)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-800">
                <GraduationCap className="size-4" aria-hidden="true" /> Ara Sınıflar{grade !== 8 ? ` · ${grade}. Sınıf` : ''} <span aria-hidden="true">▾</span>
              </button>
              {gradeMenuOpen && <div id="lower-grade-menu" onKeyDown={event => { if (event.key === 'Escape') setGradeMenuOpen(false); }}
                className="absolute left-0 top-full z-40 mt-1 grid min-w-40 rounded-xl border border-blue-200 bg-white p-1 shadow-lg">
                {LOWER_GRADES.map(item => <button key={item} type="button" onClick={() => changeGrade(item)}
                  aria-current={grade === item ? 'true' : undefined}
                  className="min-h-10 rounded-lg px-3 text-left text-sm font-semibold text-slate-800 hover:bg-blue-50">{item}. Sınıf</button>)}
                {grade !== 8 && <button type="button" onClick={() => changeGrade(8)}
                  className="min-h-10 rounded-lg px-3 text-left text-sm font-semibold text-blue-800 hover:bg-blue-50">8. Sınıf · LGS</button>}
              </div>}
            </div>
          </div>
        </header>

        <nav aria-label="Ana menü" className={`no-print sticky top-0 z-30 mx-auto grid w-full max-w-7xl auto-rows-fr grid-cols-3 gap-1 border-y border-slate-200 bg-white/95 px-1.5 py-2 backdrop-blur-xs sm:static sm:border-b-0 sm:border-t-slate-100 sm:bg-transparent sm:px-6 sm:backdrop-blur-none lg:px-8 ${showApprovals ? 'sm:grid-cols-6 lg:grid-cols-7' : 'sm:grid-cols-6'}`}>
          {navItems.map((item) => {
            const isActive = grade === 8 ? activeTab === item.id : item.id !== 'approvals' && lowerMode === lowerModeByNav[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={(event) => {
                  const menu = event.currentTarget.closest('nav');
                  if (!isActive && menu && getComputedStyle(menu).position === 'sticky') {
                    const edge = menu.previousElementSibling?.getBoundingClientRect().bottom ?? 0;
                    if (edge < 0) window.scrollBy({ top: edge, behavior: 'instant' });
                  }
                  if (grade === 8) {
                    setActiveTab(item.id);
                    if (item.id !== 'students') setSelectedStudentId(null);
                  } else if (item.id !== 'approvals') {
                    setLowerMode(lowerModeByNav[item.id]);
                    setLowerStudentId(null);
                  }
                }}
                onPointerEnter={item.id === 'weaknesses' ? warmSchoolWeakness : undefined}
                onFocus={item.id === 'weaknesses' ? warmSchoolWeakness : undefined}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-[10px] font-semibold leading-tight sm:text-xs lg:min-h-10 lg:flex-row lg:gap-1.5 lg:px-2 [&>svg]:shrink-0 ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="max-w-full text-center wrap-break-word">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main Content Container */}
      <main className={`mx-auto w-full min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 ${activeTab === 'leaderboard' || (activeTab === 'students' && !selectedStudent) ? 'max-w-[96rem]' : 'max-w-7xl'}`}>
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
              className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-black/5"
              aria-label="Bildirimi kapat"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <React.Suspense fallback={<ScreenLoading />}>
        {grade !== 8 ? (
          <>
            <LowerGradesView key={grade} grade={grade} mode={lowerMode} setMode={setLowerMode} studentId={lowerStudentId} setStudentId={setLowerStudentId}
              archive={scopedGrade(archive, grade)} cloud={cloud} onChange={saveLowerGrade} uploadOpen={upload.open} onOpenUpload={() => setIsUploadOpen(true)} onCloseUpload={() => setIsUploadOpen(false)} />
            <button type="button" className="no-print mt-4 min-h-11 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800"
              onClick={() => { changeGrade(8); setActiveTab('archive'); }}>Tüm sınıfların yedekleri</button>
          </>
        ) : activeTab === 'students' && selectedStudent ? (
          <>
            <StudentDetailView
              student={selectedStudent}
              nextExamOrder={nextExamOrder}
              onBack={() => setSelectedStudentId(null)}
              onAddManualExam={handleAddManualExam}
              onOpenUpload={() => setIsUploadOpen(true)}
            />
          </>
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
              archive={archive}
              exams={analysis.exams}
              students={analysis.students}
              onSelectStudent={handleSelectStudent}
              onOpenUpload={() => setIsUploadOpen(true)}
            />
          </div>
        ) : activeTab === 'approvals' && canManageAccounts ? (
          <TeacherApprovals key={googleUser.uid} adminUid={googleUser.uid} />
        ) : activeTab === 'leaderboard' ? (
          <LeaderboardView
            state={analysis}
            archive={archive}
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
            archive={archive}
            cloud={cloud}
            onOpenUpload={() => setIsUploadOpen(true)}
            onDeleteExam={handleDeleteExam}
            onRenameExam={handleRenameExam}
            onApplySessionCorrection={next => {
              if (persistAndSet(next)) setBannerMessage({ type: 'info', text: 'Kayıtlar cihazda birleştirildi. Ortak arşiv için Buluta Yedekle’yi seçin.' });
            }}
            onImportJson={handleImportJson}
            onRestoreJsonLocal={restoreFileLocally}
          />
        ) : (
          <SchoolWeaknessView state={analysis} onSelectStudent={handleSelectStudent} onSaveOutcomes={({examId,subject,rows,map})=>{
            const result=applyGeneralOutcomeRows(archive,examId,subject,rows,map);
            if(result.changed && !persistAndSet(result.next)) throw new Error('Kazanımlar kaydedilemedi; önceki arşiv korundu.');
            return result;
          }} />
        )}
        </React.Suspense>
      </main>

      <footer className="mt-auto border-t border-slate-200/80 bg-white/70 py-4 text-center">
        <p className="font-mono text-xs font-medium tracking-wide text-slate-500">
          by_ahmedozdemir
        </p>
      </footer>

      {grade === 8 && upload.loaded && <React.Suspense fallback={upload.open ? <ScreenLoading /> : null}>
        <UploadModal
          isOpen={upload.open}
          onClose={() => setIsUploadOpen(false)}
          onBundlesParsed={handleBundlesParsed}
          existingExams={archive.exams}
          nextExamOrder={nextExamOrder}
        />
      </React.Suspense>}
      {scan.loaded && <React.Suspense fallback={null}>
        <ExamScanDialog open={scan.open} onClose={() => setScan({ loaded: true, open: false })} />
      </React.Suspense>}
      {restorePreview && <CloudRestoreConfirmation preview={restorePreview} onAnswer={answerRestorePreview} />}
      <OfflineIndicator />
    </div>
  );
}
