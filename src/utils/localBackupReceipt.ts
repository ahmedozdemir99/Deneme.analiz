import type { ExamArchiveState, LowerGrade } from '../types/exam';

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

export function sharedRestoreReceipt(local: LocalCopies, cloud: ExamArchiveState) {
  const base = cloudArchiveReceipt('restore', local);
  if (base.type === 'error') return base;
  const grades: LowerGrade[] = [5, 6, 7];
  const summary = grades.flatMap(grade => {
    const exams = cloud.lowerGrades?.[grade]?.exams.length ?? 0;
    return exams ? [grade + '. sınıf: ' + exams] : [];
  });
  return {
    ...base,
    text: base.text + ' 8. sınıf: ' + cloud.exams.length + ' deneme. ' +
      (summary.length ? 'Ara sınıflar (' + summary.join(', ') + ').'
        : 'Ortak bulutta henüz 5–7. sınıf denemesi yok. Denemenin yüklendiği cihazdan Buluta Yedekle seçilmeli.'),
  };
}
