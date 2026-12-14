export type DenemeProfileRole = 'student' | 'teacher';

type Access = { role: 'admin' } | { role: DenemeProfileRole; profileRole: DenemeProfileRole };

export interface VerifiedRoleReaders {
  readTeacherApproval: () => Promise<boolean>;
  readAdmin: () => Promise<boolean>;
  readLegacyTeacher: () => Promise<boolean>;
  registerOrResolveStudentProfile: () => Promise<DenemeProfileRole>;
}

/** A confirmed teacher should not depend on profile/contact registration or legacy lookups.
 * These sources are network-only, verified by Firestore rules; no local grant is used.
 */
export async function resolveVerifiedDenemeRole(readers: VerifiedRoleReaders): Promise<Access> {
  if (await readers.readTeacherApproval()) return { role: 'teacher', profileRole: 'teacher' };
  if (await readers.readAdmin()) return { role: 'admin' };
  if (await readers.readLegacyTeacher()) return { role: 'teacher', profileRole: 'student' };
  const role = await readers.registerOrResolveStudentProfile();
  return { role, profileRole: role };
}
