import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudArchiveReceipt, revisionForLocalCopies, writeLocalBackupCopies, summarizeSharedBackup } from './localBackupReceipt';

test('a cloud upload remains confirmed when the browser cannot save an archive copy', () => {
  const quota = () => { throw new Error('quota'); };
  const missingBranches = writeLocalBackupCopies(quota, () => true);
  const missingLgs = writeLocalBackupCopies(() => {}, () => false);
  assert.deepEqual(missingBranches, { branchesSaved: false, lgsSaved: true });
  assert.deepEqual(missingLgs, { branchesSaved: true, lgsSaved: false });
  for (const copies of [missingBranches, missingLgs]) {
    const receipt = cloudArchiveReceipt('upload', copies);
    assert.equal(receipt.type, 'error');
    assert.match(receipt.text, /bulut yedeği kaydedildi, ancak cihazdaki kopya tam kaydedilemedi/);
  }
});

test('restore confirms a local copy only when both archive writes succeed', () => {
  const ok = writeLocalBackupCopies(() => {}, () => true);
  assert.equal(cloudArchiveReceipt('restore', ok).type, 'info');
  const failed = writeLocalBackupCopies(() => {}, () => { throw new Error('quota'); });
  const receipt = cloudArchiveReceipt('restore', failed);
  assert.equal(receipt.type, 'error');
  assert.match(receipt.text, /yedeği okundu/);
  assert.match(receipt.text, /cihazdaki kopya tam kaydedilemedi/);
});

test('an incomplete device copy cannot be reused as a matching cloud revision', () => {
  const copies = writeLocalBackupCopies(() => {}, () => false);
  assert.notEqual(revisionForLocalCopies('rev-123', copies), 'rev-123');
  assert.notEqual(revisionForLocalCopies(null, copies), null);
  assert.equal(revisionForLocalCopies('rev-123', { branchesSaved: true, lgsSaved: true }), 'rev-123');
  assert.equal(revisionForLocalCopies('rev-123'), 'rev-123');
});

test('shared restore distinguishes an LGS-only backup from lower-grade results', async () => {
  const { sharedRestoreReceipt } = await import('./localBackupReceipt');
  const local = { branchesSaved: true, lgsSaved: true };
  const exam = { id: 'test', name: 'Örnek', fileName: 'test.pdf', schoolName: '', location: '', examDate: '', uploadedAt: '', examOrder: 1, studentCount: 0 };
  assert.match(sharedRestoreReceipt(local, {exams:[exam],students:[]}).text, /8. sınıf: 1 deneme.*henüz 5–7. sınıf denemesi yok/);
  assert.match(sharedRestoreReceipt(local, {exams:[exam],students:[],lowerGrades:{5:{exams:[exam],students:[]}}}).text, /5\. sınıf: 1 deneme/);
  assert.doesNotMatch(sharedRestoreReceipt({branchesSaved:true,lgsSaved:false}, {exams:[],students:[]}).text, /Ara sınıflar/);
});

test('branch-only backups remain restorable; empty cloud never replaces a device archive', () => {
  assert.equal(summarizeSharedBackup({ exams: [], students: [] }, 0).total, 0);
  assert.equal(summarizeSharedBackup({ exams: [], students: [] }, 1).total, 1);
  const branchExam = { id: 'example', name: 'Demo', date: '2026-12-18', subject: 'matematik' as const, results: [] };
  const summary = summarizeSharedBackup({ exams: [], students: [], lowerGrades: {
    5: { exams: [], students: [], branchExams: [branchExam] },
  } }, 0);
  assert.equal(summary.total, 1);
  assert.match(summary.text, /5\. sınıf: 0 deneme, 1 branş denemesi/);
});
