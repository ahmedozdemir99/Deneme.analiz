import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudArchiveReceipt, revisionForLocalCopies, writeLocalBackupCopies } from './localBackupReceipt';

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
