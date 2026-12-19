import { mergeGradeScopes } from '../standalone/lowerGradeArchives';
import { RecoveryCopyError, savePreMergeRecoveryCopy } from '../utils/cloudRecoveryCopy';
import { cloudArchiveReceipt, sharedRestoreReceipt, revisionForLocalCopies, summarizeSharedBackup, type CloudRestorePreview } from '../utils/localBackupReceipt';
import type { BranchExam } from '../utils/branchHistory';
import { readBranchExams, mergeBranchBackup, makeArchiveJson } from '../utils/branchArchive';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  browserPopupRedirectResolver,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { auth, firebaseProjectId, googleProvider } from '../firebase';
import { ExamArchiveState } from '../types/exam';
import {
  replaceSharedSnapshot,
  readSharedSnapshot,
  readSharedArchiveRevision,
  mergeLocalAndCloudArchives,
} from '../utils/cloudBackup';


// Keep the baseline per open tab and persist it for reloads. Do not adopt another
// tab's newer revision merely by reading localStorage during a save.
function readBaseline(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeBaseline(key: string, revision: string | null) {
  try { if (revision === null) localStorage.removeItem(key); else localStorage.setItem(key, revision); } catch { /* next reload must restore */ }
}

const PENDING_EXAMS_KEY = 'lgs_pending_cloud_exams_v2';
const LAST_CLOUD_BACKUP_AT_KEY = 'lgs_last_cloud_backup_at_v1';

export type CloudSyncStatus =
  | 'idle'
  | 'hydrating'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error'
  | 'offline';

export interface UseCloudBackupResult {
  restorePreview: CloudRestorePreview | null;
  answerRestorePreview: (confirmed: boolean) => void;
  user: User | null;
  authReady: boolean;
  syncStatus: CloudSyncStatus;
  lastBackupAt: Date | null;
  errorMessage: string | null;
  errorCode: string | null;
  isSigningIn: boolean;
  hasPendingChanges: boolean;
  isInIframe: boolean;
  currentHostname: string;
  firebaseProjectId: string;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  signOutFromCloud: () => Promise<void>;
  queueNewExams: (next: ExamArchiveState, examIds: string[]) => void;
  backupNow: (imported?: { archive: ExamArchiveState; branches?: BranchExam[] }) => Promise<boolean>;
  restoreFromCloud: () => Promise<boolean>;
}

function extractErrorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code;
  }
  const raw = error instanceof Error ? error.message : String(error);
  const match = raw.match(/\((auth\/[a-z0-9-]+|permission-denied|unavailable|resource-exhausted)\)/i);
  if (match) return match[1];
  const bareAuth = raw.match(/(auth\/[a-z0-9-]+)/i);
  if (bareAuth) return bareAuth[1];
  return null;
}

function parseFriendlyError(error: unknown): { code: string | null; message: string } {
  if (error instanceof RecoveryCopyError) {
    return { code: 'local-recovery-copy-failed', message: error.message + ' JSON yedeği indirip tarayıcı depolama izinlerini kontrol edin.' };
  }
  const code = extractErrorCode(error);
  const raw = error instanceof Error ? error.message : String(error);
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  if (code === 'resource-exhausted' || code === 'firestore/resource-exhausted') {
    return {
      code: 'resource-exhausted',
      message: 'Firebase bu işlemi kullanım sınırı nedeniyle durdurdu. Yerel arşiv ve önceki bulut yedeği korunur. Kota dolduysa Türkiye saatiyle yaklaşık 10.00 (yaz) veya 11.00 (kış) sonrasında yeniden deneyin.',
    };
  }
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return { code: 'permission-denied', message: 'Bu Google hesabı ortak arşivi açamadı. Öğretmen onayı verilen hesapla giriş yapıldığını kontrol edin. Cihazdaki arşiv değiştirilmedi.' };
  }
  if (raw.startsWith('Ortak arşiv değişmiş')) return { code: 'stale-archive', message: raw };

  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) {
      const lower = parsed.error.toLowerCase();
      if (lower.includes('quota') || lower.includes('resource-exhausted')) {
        return {
          code: 'quota-exceeded',
          message:
            'Bulut veritabanı günlük ücretsiz kullanım kotası doldu. Kota yarın sıfırlanacaktır; verileriniz cihazınızda güvenle saklanıyor.',
        };
      }
      if (lower.includes('permission') || lower.includes('insufficient')) {
        return {
          code: 'permission-denied',
          message:
            'Bulut veritabanı erişim izni doğrulanamadı. Google hesabınızla çıkış yapıp yeniden giriş yapmayı deneyin.',
        };
      }
      if (lower.includes('offline') || lower.includes('network') || lower.includes('unavailable')) {
        return {
          code: 'network-offline',
          message:
            'İnternet bağlantısı veya bulut sunucusuna erişim kurulamadı. Bağlantı geldiğinde yedeklemeyi yeniden deneyebilirsiniz.',
        };
      }
      return { code, message: `Bulut hatası: ${parsed.error}` };
    }
  } catch {
    // Plain Firebase Auth / runtime error
  }

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        message: `Bu alan adı (${hostname || 'mevcut site'}) Firebase Yetkili Alan Adları listesinde kayıtlı değil. Firebase Console → Authentication → Settings → Authorized domains bölümüne "${hostname}" adresini eklemeniz gerekir.`,
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        message:
          'Google giriş penceresi tamamlanmadan kapatıldı. Mobilde/PWA kullanıyorsanız aşağıdaki "Yönlendirme ile Giriş Yap" seçeneğini deneyin.',
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Önceki giriş isteği iptal edildi. Lütfen tekrar dokunun.',
      };
    case 'auth/popup-blocked':
      return {
        code,
        message:
          'Tarayıcı Google açılır penceresini engelledi. Açılır pencerelere izin verin veya mobil yönlendirme ile giriş yapın.',
      };
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return {
        code,
        message:
          'Bu tarayıcı ortamı açılır pencere veya çerez depolamasını kısıtlıyor. Normal Chrome sekmesinde açarak veya yönlendirme ile giriş yaparak deneyin.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        message:
          'Google oturum sunucularına bağlanılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Firebase projesinde Google ile oturum açma sağlayıcısı etkin değil. Firebase Console → Authentication → Sign-in method bölümünden Google seçeneğini etkinleştirin.',
      };
    case 'auth/internal-error':
      return {
        code,
        message:
          'Google giriş penceresi bu cihazda başlatılamadı (auth/internal-error). "Yönlendirme ile Giriş Yap" seçeneğini deneyin veya sayfayı yenileyin.',
      };
    default:
      return {
        code,
        message: code
          ? `Google bulut bağlantısı başarısız (${code}). Lütfen tekrar deneyin.`
          : `Google bulut bağlantısı başarısız: ${raw.slice(0, 140)}`,
      };
  }
}

export function useCloudBackup(
  archive: ExamArchiveState,
  onReplaceArchive: (next: ExamArchiveState, branches?: BranchExam[]) => boolean,
  onNotify?: (msg: { type: 'info' | 'error'; text: string }) => void
): UseCloudBackupResult {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle'
  );
  const [lastBackupAt, setLastBackupAt] = useState<Date | null>(() => {
    try {
      const saved = localStorage.getItem(LAST_CLOUD_BACKUP_AT_KEY);
      return saved ? new Date(saved) : null;
    } catch {
      return null;
    }
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [hasPendingChanges, setHasPendingChanges] = useState(false);
  const [restorePreview, setRestorePreview] = useState<CloudRestorePreview | null>(null);
  const restoreAnswerRef = useRef<((confirmed: boolean) => void) | null>(null);
  const answerRestorePreview = useCallback((confirmed: boolean) => {
    const answer = restoreAnswerRef.current;
    restoreAnswerRef.current = null;
    setRestorePreview(null);
    answer?.(confirmed);
  }, []);
  const confirmRestore = useCallback((preview: CloudRestorePreview): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      restoreAnswerRef.current = resolve;
      setRestorePreview(preview);
    });
  }, []);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';

  const baseline = useRef<{ key: string; revision: string | null } | null>(null);
  const archiveRef = useRef<ExamArchiveState>(archive);
  const userRef = useRef<User | null>(user);
  const hydratedUidRef = useRef<string | null>(null);
  const hydrationRef = useRef<Promise<boolean> | null>(null);
  const syncInFlightRef = useRef<Promise<boolean> | null>(null);
  const pendingExamIdsRef = useRef(new Set<string>());

  archiveRef.current = archive;

  const persistPendingExams = useCallback((uid: string) => {
    const ids = [...pendingExamIdsRef.current];
    setHasPendingChanges(ids.length > 0);
    try {
      localStorage.setItem(`${PENDING_EXAMS_KEY}:${uid}`, JSON.stringify(ids));
    } catch {
      // Pending exams can still be retried during this session.
    }
  }, []);

  const persistBackupTimestamp = useCallback((date: Date) => {
    setLastBackupAt(date);
    try {
      localStorage.setItem(LAST_CLOUD_BACKUP_AT_KEY, date.toISOString());
    } catch {
      // ignore
    }
  }, []);

  const backupNow = useCallback(async (imported?: { archive: ExamArchiveState; branches?: BranchExam[] }): Promise<boolean> => {
    const activeUser = userRef.current;
    if (!activeUser) return false;
    if (syncInFlightRef.current || hydrationRef.current) return false;
    if (!navigator.onLine) {
      setSyncStatus('offline');
      return false;
    }

    const task = (async () => {
      if (userRef.current?.uid !== activeUser.uid) return false;
      setSyncStatus('syncing');
      setErrorMessage(null);
      setErrorCode(null);
      try {
        const original = archiveRef.current;
        const localBranches = readBranchExams();
        let source = imported?.archive ?? original;
        const gradeOnlyFile = !!imported && !imported.archive.exams.length && !imported.archive.students.length &&
          Object.keys(imported.archive.lowerGrades ?? {}).length > 0;
        let branches = imported ? (gradeOnlyFile && !imported.branches?.length ? undefined : imported.branches) : localBranches;
        let expected = imported ? undefined : (baseline.current?.revision ?? null);
        let reconciled = false;
        if (!imported) {
          const remoteRevision = await readSharedArchiveRevision(activeUser.uid);
          if (userRef.current?.uid !== activeUser.uid) return false;
          if (remoteRevision !== expected) {
            const cloud = await readSharedSnapshot(activeUser.uid);
            if (userRef.current?.uid !== activeUser.uid) return false;
            // Keep a recovery copy before reconciling two independent versions.
            await savePreMergeRecoveryCopy(activeUser.uid, makeArchiveJson(original, localBranches));
            if (userRef.current?.uid !== activeUser.uid) return false;
            if (archiveRef.current !== original || JSON.stringify(readBranchExams()) !== JSON.stringify(localBranches)) {
              throw new Error('Yedekleme sırasında yerel arşiv değişti. Yeniden deneyin.');
            }
            source = mergeLocalAndCloudArchives(original, cloud.archive).merged;
            branches = mergeBranchBackup(cloud.branches, localBranches).exams;
            if (!window.confirm('Bulut arşivi güncellenmiş. Yerel ve bulut kayıtları birleştirilecek; mevcut bulut sonuçları korunacak. Cihazdaki arşivin güvenlik kopyası alındı. Devam edilsin mi?')) {
              setSyncStatus('idle');
              return false;
            }
            expected = cloud.revision;
            reconciled = true;
          }
          if (archiveRef.current !== original || JSON.stringify(readBranchExams()) !== JSON.stringify(localBranches)) {
            throw new Error('Yedekleme sırasında yerel arşiv değişti. Yeniden deneyin.');
          }
        }
        const saved = await replaceSharedSnapshot(
          activeUser.uid,
          activeUser.displayName || activeUser.email || 'Öğretmen',
          source,
          branches,
          undefined,
          expected
        );
        if (userRef.current?.uid !== activeUser.uid) return false;
        if (!saved) { setSyncStatus('idle'); return false; }
        let copies: { branchesSaved: boolean; lgsSaved: boolean } | undefined;
        if (imported || (reconciled && archiveRef.current === original && JSON.stringify(readBranchExams()) === JSON.stringify(localBranches))) {
          const localResult = gradeOnlyFile ? { ...source, exams: original.exams, students: original.students } : source;
          const localSaved = onReplaceArchive(localResult, gradeOnlyFile && !branches ? undefined : saved.branches);
          copies = { branchesSaved: localSaved, lgsSaved: localSaved };
          if (copies.lgsSaved) archiveRef.current = localResult;
          if (imported || !copies.branchesSaved || !copies.lgsSaved) onNotify?.(cloudArchiveReceipt('upload', copies));
        }
        if (archiveRef.current === source) pendingExamIdsRef.current.clear();
        persistPendingExams(activeUser.uid);
        if (baseline.current) {
          baseline.current.revision = revisionForLocalCopies(saved.revision, copies);
          writeBaseline(baseline.current.key, baseline.current.revision);
        }
        persistBackupTimestamp(saved.timestamp);
        if (saved.unchanged && !imported) onNotify?.({ type: 'info', text: 'Arşiv zaten bulutta güncel. Yeni yazma yapılmadı.' });
        setSyncStatus(pendingExamIdsRef.current.size ? 'pending' : 'synced');
        return true;
      } catch (error) {
        if (userRef.current?.uid !== activeUser.uid) return false;
        const friendly = parseFriendlyError(error);
        setErrorMessage(friendly.message + ' Yedekleme tek işlem olarak yapılır; yerel arşivinizi koruyun.');
        setErrorCode(friendly.code);
        setSyncStatus('error');
        return false;
      }
    })();
    syncInFlightRef.current = task;
    try {
      return await task;
    } finally {
      syncInFlightRef.current = null;
    }
  }, [persistBackupTimestamp, persistPendingExams, onReplaceArchive, onNotify]);

  const queueNewExams = useCallback((next: ExamArchiveState, examIds: string[]) => {
    const activeUser = userRef.current;
    if (!activeUser || examIds.length === 0) return;
    archiveRef.current = next;
    for (const id of examIds) pendingExamIdsRef.current.add(id);
    persistPendingExams(activeUser.uid);
    // Manual-only mode: never write to cloud until the user clicks backup.
  }, [persistPendingExams]);

  const readCloudArchive = useCallback(async (activeUser: User, restore = false): Promise<boolean> => {
    setSyncStatus('hydrating');
    setErrorMessage(null);
    setErrorCode(null);
    try {
      const cloud = await readSharedSnapshot(activeUser.uid);
      if (userRef.current?.uid !== activeUser.uid) return false;
      const scope = summarizeSharedBackup(cloud.archive, cloud.branches.length);
      if (scope.total > 0) {
        const local = archiveRef.current;
        const localBranches = readBranchExams();
        if (local.students.length || summarizeSharedBackup(local, localBranches.length).total > 0) {
          const approved = await confirmRestore({ summary: scope.text, savedAt: cloud.lastBackupAt });
          if (userRef.current?.uid !== activeUser.uid) return false;
          if (!approved) {
            setSyncStatus(pendingExamIdsRef.current.size > 0 ? 'pending' : 'idle');
            return false;
          }
          // Do not replace edits made while the preview was open.
          if (archiveRef.current !== local || JSON.stringify(readBranchExams()) !== JSON.stringify(localBranches)) {
            throw new Error('Önizleme açıkken cihazdaki arşiv değişti. Yerel kayıtlar korundu. Yeniden Buluttan Geri Yükle seçin.');
          }
        }
        const restored = { ...cloud.archive, lowerGrades: mergeGradeScopes(local.lowerGrades, cloud.archive.lowerGrades) };
        const localSaved = onReplaceArchive(restored, cloud.branches);
        const copies = { branchesSaved: localSaved, lgsSaved: localSaved };
        if (!localSaved) {
          const notice = sharedRestoreReceipt(copies, cloud.archive, cloud.branches.length);
          setErrorCode('local-restore-save-failed');
          setErrorMessage(notice.text);
          if (restore) onNotify?.(notice);
          setSyncStatus('error');
          return false;
        }
        if (baseline.current) {
          baseline.current.revision = revisionForLocalCopies(cloud.revision, copies);
          writeBaseline(baseline.current.key, baseline.current.revision);
        }
        if (copies.lgsSaved) archiveRef.current = restored;
        pendingExamIdsRef.current.clear();
        persistPendingExams(activeUser.uid);
        if (restore) {
          onNotify?.(sharedRestoreReceipt(copies, cloud.archive, cloud.branches.length));
        }
      } else if (restore) {
        onNotify?.({ type: 'info', text: 'Ortak okul bulutunda geri yüklenecek deneme bulunamadı. Denemenin kayıtlı olduğu cihazda önce Buluta Yedekle seçilmeli.' });
      }
      if (cloud.lastBackupAt) persistBackupTimestamp(cloud.lastBackupAt);
      setSyncStatus(pendingExamIdsRef.current.size > 0 ? 'pending' : scope.total > 0 ? 'synced' : 'idle');
      return scope.total > 0;
    } catch (error) {
      if (userRef.current?.uid !== activeUser.uid) return false;
      const friendly = parseFriendlyError(error);
      setErrorMessage(friendly.message);
      setErrorCode(friendly.code);
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
      return false;
    }
  }, [confirmRestore, onNotify, onReplaceArchive, persistBackupTimestamp, persistPendingExams]);

  // Complete any pending mobile/PWA redirect sign-in on startup
  useEffect(() => {
    if (isInIframe) return;
    let active = true;
    getRedirectResult(auth, browserPopupRedirectResolver)
      .then((result) => {
        if (!active || !result?.user) return;
        onNotify?.({
          type: 'info',
          text: 'Google hesabınız bağlandı. Buluta yalnızca Yedekle düğmesine bastığınızda veri gönderilir.',
        });
      })
      .catch((error) => {
        if (!active) return;
        const friendly = parseFriendlyError(error);
        setErrorMessage(friendly.message);
        setErrorCode(friendly.code);
      });
    return () => {
      active = false;
    };
  }, [isInIframe, onNotify]);

  useEffect(() => {
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      userRef.current = nextUser;
      setAuthReady(true);
      const uid = nextUser?.uid ?? null;
      if (hydratedUidRef.current === uid) return;
      answerRestorePreview(false);
      hydratedUidRef.current = uid;
      pendingExamIdsRef.current = new Set();
      setHasPendingChanges(false);
      if (!nextUser) {
        baseline.current = null;
        hydrationRef.current = null;
        setSyncStatus('idle');
        return;
      }

      const key = 'deneme-shared-revision:v1:' + nextUser.uid;
      baseline.current = { key, revision: readBaseline(key) };
      try {
        const ids: unknown = JSON.parse(localStorage.getItem(`${PENDING_EXAMS_KEY}:${uid}`) ?? '[]');
        if (Array.isArray(ids)) {
          pendingExamIdsRef.current = new Set(ids.filter((id): id is string => typeof id === 'string'));
          setHasPendingChanges(pendingExamIdsRef.current.size > 0);
        }
      } catch {
        // Invalid local backup metadata does not affect the archive.
      }
      // Manual-only mode: signing in must not read or merge cloud data.
      hydrationRef.current = null;
      setSyncStatus(pendingExamIdsRef.current.size > 0 ? 'pending' : 'idle');
    });
  }, [answerRestorePreview]);

  useEffect(() => {
    const handleOffline = () => setSyncStatus('offline');
    const handleOnline = () => {
      setSyncStatus((status) => status === 'offline'
        ? pendingExamIdsRef.current.size > 0 ? 'pending' : 'idle'
        : status);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const signInWithGoogleRedirect = useCallback(async () => {
    setIsSigningIn(true);
    setErrorMessage(null);
    setErrorCode(null);
    try {
      await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
    } catch (error) {
      const friendly = parseFriendlyError(error);
      setErrorMessage(friendly.message);
      setErrorCode(friendly.code);
      onNotify?.({ type: 'error', text: friendly.message });
      setIsSigningIn(false);
    }
  }, [onNotify]);

  const signInWithGoogle = useCallback(async () => {
    setIsSigningIn(true);
    setErrorMessage(null);
    setErrorCode(null);
    try {
      await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
      onNotify?.({
        type: 'info',
        text: 'Google hesabınız bağlandı. Buluta yalnızca Yedekle düğmesine bastığınızda veri gönderilir.',
      });
    } catch (error) {
      const code = extractErrorCode(error);
      // On standalone mobile PWA / direct browser tab (NOT inside an iframe),
      // automatically fall back to redirect flow when popup is blocked or unsupported.
      const shouldFallbackToRedirect =
        !isInIframe &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/internal-error');

      if (shouldFallbackToRedirect) {
        try {
          await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
          return;
        } catch (redirectError) {
          const friendly = parseFriendlyError(redirectError);
          setErrorMessage(friendly.message);
          setErrorCode(friendly.code);
          onNotify?.({ type: 'error', text: friendly.message });
          return;
        }
      }

      const friendly = parseFriendlyError(error);
      setErrorMessage(friendly.message);
      setErrorCode(friendly.code);
      onNotify?.({ type: 'error', text: friendly.message });
    } finally {
      setIsSigningIn(false);
    }
  }, [isInIframe, onNotify]);

  const signOutFromCloud = useCallback(async () => {
    if (!userRef.current || syncInFlightRef.current || hydrationRef.current) return;
    try {
      await signOut(auth);
      onNotify?.({ type: 'info', text: 'Oturum kapatıldı. Yerel verileriniz cihazınızda korunuyor.' });
    } catch (error) {
      const friendly = parseFriendlyError(error);
      onNotify?.({ type: 'error', text: friendly.message });
    }
  }, [onNotify]);

  const restoreFromCloud = useCallback(async (): Promise<boolean> => {
    const activeUser = userRef.current;
    if (!activeUser || syncInFlightRef.current || hydrationRef.current) return false;
    const task = readCloudArchive(activeUser, true);
    hydrationRef.current = task;
    try { return await task; } finally { hydrationRef.current = null; }
  }, [readCloudArchive]);

  return {
    user,
    authReady,
    syncStatus,
    lastBackupAt,
    restorePreview,
    answerRestorePreview,
    errorMessage,
    errorCode,
    isSigningIn,
    hasPendingChanges,
    isInIframe,
    currentHostname,
    firebaseProjectId,
    signInWithGoogle,
    signInWithGoogleRedirect,
    signOutFromCloud,
    queueNewExams,
    backupNow,
    restoreFromCloud,
  };
}
