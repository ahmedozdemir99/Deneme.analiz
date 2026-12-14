import assert from 'node:assert/strict';
import { resolveVerifiedDenemeRole } from '../src/utils/denemeRoleResolution';

const blocked = async (): Promise<never> => { throw new Error('Firebase denied optional write or secondary lookup'); };
assert.deepEqual(await resolveVerifiedDenemeRole({
  readTeacherApproval: async () => true, readAdmin: blocked, readLegacyTeacher: blocked, registerOrResolveStudentProfile: blocked,
}), { role: 'teacher', profileRole: 'teacher' });
assert.deepEqual(await resolveVerifiedDenemeRole({
  readTeacherApproval: async () => false, readAdmin: async () => false, readLegacyTeacher: async () => false,
  registerOrResolveStudentProfile: async () => 'student',
}), { role: 'student', profileRole: 'student' });
await assert.rejects(resolveVerifiedDenemeRole({
  readTeacherApproval: blocked, readAdmin: async () => false, readLegacyTeacher: async () => false,
  registerOrResolveStudentProfile: async () => 'student',
}), /Firebase denied/);
console.log('Approved teachers can enter without profile writes; missing or unverified approval grants no access');
