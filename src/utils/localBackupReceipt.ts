import type { ExamArchiveState, LowerGrade } from '../types/exam';

export interface CloudRestorePreview {
  summary: string;
  savedAt: Date | null;
}

export function writeLocalBackupCopies(writeBranches: () => void, writeLgs: () => boolean) {
  let branchesSaved = false;
  let lgsSaved = false;
  try { writeBranches(); branchesSaved = true; } catch { /* Local storage may be full. */ }
  try { lgsSaved = writeLgs(); } catch { /* Cloud confirmation remains valid. */ }
  return { branchesSaved, lgsSaved };
}

type LocalCopies = ReturnType<typeof writeLocalBackupCopies>;

// This marker differs from server revisions (including null on legacy backups).
// A later backup must reconcile with cloud instead of trusting incomplete local data.
export function revisionForLocalCopies(revision: string | null, local?: LocalCopies): string | null {
  return !local || (local.branchesSaved && local.lgsSaved) ? revision : 'local-copy-incomplete';
}

export function cloudArchiveReceipt(direction: 'upload' | 'restore', local: LocalCopies): { type: 'info' | 'error'; text: string } {
  if (!local.branchesSaved || !local.lgsSaved) {
    return {
      type: 'error',
      text: direction === 'upload'
        ? 'Ortak bulut yedeği kaydedildi, ancak cihazdaki kopya tam kaydedilemedi. Yer açtıktan sonra buluttan geri yüklemeyi deneyin.'
        : 'Ortak bulut yedeği okundu, ancak cihazdaki kopya tam kaydedilemedi. Depolama alanını kontrol edip yeniden deneyin.',
    };
  }
  return {
    type: 'info',
    text: direction === 'upload' ? 'Yedek ortak buluta ve bu cihaza kaydedildi.' : 'Bulut yedeği bu cihaza geri yüklendi.',
  };
}

export function summarizeSharedBackup(archive: ExamArchiveState, branchCount: number) {
  const gradeCounts = ([5, 6, 7] as LowerGrade[]).map(grade => ({
    grade,
    exams: archive.lowerGrades?.[grade]?.exams.length ?? 0,
    branches: archive.lowerGrades?.[grade]?.branchExams?.length ?? 0,
  }));
  return {
    total: archive.exams.length + branchCount + gradeCounts.reduce((sum, scope) => sum + scope.exams + scope.branches, 0),
    text: [
      '8. sınıf: ' + archive.exams.length + ' deneme, ' + branchCount + ' branş denemesi',
      ...gradeCounts.filter(scope => scope.exams || scope.branches)
        .map(scope => scope.grade + '. sınıf: ' + scope.exams + ' deneme, ' + scope.branches + ' branş denemesi'),
    ].join(' · '),
  };
}

export function sharedRestoreReceipt(local: LocalCopies, cloud: ExamArchiveState, branchCount = 0) {
  const base = cloudArchiveReceipt('restore', local);
  if (base.type === 'error') return base;
  const hasLower = ([5, 6, 7] as LowerGrade[]).some(grade =>
    cloud.lowerGrades?.[grade]?.exams.length || cloud.lowerGrades?.[grade]?.branchExams?.length
  );
  return { ...base, text: base.text + ' ' + summarizeSharedBackup(cloud, branchCount).text + '.' +
    (hasLower ? '' : ' Ortak yedekte henüz 5–7. sınıf denemesi yok.') };
}
