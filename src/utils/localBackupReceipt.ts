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
