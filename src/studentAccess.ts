import { resolveVerifiedDenemeRole } from './utils/denemeRoleResolution';
import type { User } from 'firebase/auth';
import { FirebaseError } from 'firebase/app';
import { collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp, setDoc } from 'firebase/firestore';
import { sharedDb } from './firebase';
import type { StudentProfile } from './types/exam';
import { sanitizeFirestoreId } from './utils/cloudBackup';

const archiveId = 'bilge_ortak_arsiv';
export const administratorEmail = 'ahmedkadiri99@gmail.com';

export type AccountRole = 'student' | 'teacher';

type AccountImportDetails = { role: 'teacher' } | {
  role: 'student'; studentId: string; studentNumber: string; studentName: string;
};

export type AccountImport = { email: string } & AccountImportDetails;

type DenemeAccess = { role: 'admin' } | { role: AccountRole; profileRole: AccountRole };

export type DenemeAccount = {
  uid: string;
  displayName: string;
  email: string;
  role: AccountRole;
};

function accountDocument(uid: string) {
  return doc(sharedDb, 'users', uid);
}

function contactDocument(uid: string) {
  return doc(sharedDb, 'users', uid, 'private', 'contact');
}

function studentDocument(id: string) {
  return doc(sharedDb, 'denemeArchives', archiveId, 'students', id);
}

function linkDocument(uid: string) {
  return doc(sharedDb, 'denemeStudentLinks', uid);
}

function importDocument(email: string) {
  return doc(sharedDb, 'denemeAccountImports', email);
}

function isPermissionDenied(error: unknown) {
  return error instanceof FirebaseError && error.code === 'permission-denied';
}

export async function readDenemeAccess(user: User): Promise<DenemeAccess> {
  if (!user.emailVerified || !user.providerData.some(provider => provider.providerId === 'google.com')) {
    throw new Error('Doğrulanmış Google hesabıyla giriş yapılmalı.');
  }
  const owner = user.email === administratorEmail;
  // The reads are independent, but both must come from Firestore before granting access.
  const [config, profile] = await Promise.all([
    getDocFromServer(doc(sharedDb, 'denemeAccessConfig', 'studentPortal')),
    owner ? null : getDocFromServer(accountDocument(user.uid)),
  ]);
  if (config.data()?.enabled !== true) {
    throw new Error('Öğrenci portalı bulutta etkin değil.');
  }

  if (owner) return { role: 'admin' };
  const optionalDocumentExists = async (path: 'admins' | 'denemeLegacyTeachers') => {
    try {
      return (await getDocFromServer(doc(sharedDb, path, user.uid))).exists();
    } catch (error) {
      if (isPermissionDenied(error)) return false;
      throw error;
    }
  };
  return resolveVerifiedDenemeRole({
    readTeacherApproval: async () => profile?.exists() === true && profile.data().role === 'teacher',
    readAdmin: () => optionalDocumentExists('admins'),
    readLegacyTeacher: () => optionalDocumentExists('denemeLegacyTeachers'),
    registerOrResolveStudentProfile: () => registerAccount(user),
  });
}

export function watchDenemeProfileRole(uid: string, onRoleChange: (role: AccountRole) => void) {
  return onSnapshot(accountDocument(uid), { includeMetadataChanges: true }, (snapshot) => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    onRoleChange(snapshot.data()?.role === 'teacher' ? 'teacher' : 'student');
  }, (error) => console.warn('Öğretmen onayı otomatik olarak izlenemedi.', error.code));
}

async function registerAccount(user: User): Promise<AccountRole> {
  const profileRef = accountDocument(user.uid);
  const contactRef = contactDocument(user.uid);
  const email = user.email ?? '';
  const name = user.displayName?.trim().slice(0, 100) ?? '';

  const normalizedEmail = email.toLowerCase();
  const pendingRef = normalizedEmail && !normalizedEmail.includes('/') ? importDocument(normalizedEmail) : null;
  let hasPendingImport = false;
  if (pendingRef) {
    try {
      hasPendingImport = (await getDocFromServer(pendingRef)).exists();
    } catch (error) {
      if (!isPermissionDenied(error)) throw error;
    }
  }

  const saveProfile = (withImport: boolean) => runTransaction(sharedDb, async (transaction) => {
    const profile = await transaction.get(profileRef);
    const contact = await transaction.get(contactRef);
    const pending = withImport && pendingRef ? await transaction.get(pendingRef) : null;
    const imported = pending?.data() as AccountImportDetails | undefined;
    const currentRole = profile.data()?.role;
    const role = currentRole === 'admin' ? 'admin' : imported?.role ?? currentRole ?? 'student';
    if (!profile.exists()) {
      transaction.set(profileRef, {
        uid: user.uid,
        displayName: name.length >= 2 ? name : 'Google kullanıcısı',
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (role !== currentRole) {
      transaction.update(profileRef, { role, updatedAt: serverTimestamp() });
    }
    if (email.length >= 3 && email.length <= 160 && contact.data()?.email !== email) {
      transaction.set(contactRef, { ownerId: user.uid, email, updatedAt: serverTimestamp() });
    }
    if (imported && pending && currentRole !== 'admin') {
      if (imported.role === 'student') {
        const { studentId, studentNumber, studentName } = imported;
        transaction.set(linkDocument(user.uid), { studentId, studentNumber, studentName });
      }
      transaction.delete(pending.ref);
    }
    return role === 'teacher' ? 'teacher' : 'student';
  });
  try {
    return await saveProfile(hasPendingImport);
  } catch (error) {
    if (!hasPendingImport || !isPermissionDenied(error)) throw error;
    return saveProfile(false);
  }
}

const hiddenListKey = (adminUid: string) => `deneme:hidden-approval-accounts:${adminUid}`;
const hiddenAccountRef = (uid: string) => doc(sharedDb, 'denemeHiddenApprovalAccounts', uid);

function readLocalHiddenAccounts(adminUid: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(hiddenListKey(adminUid)) ?? '[]');
    return Array.isArray(value) ? value.filter((uid) => typeof uid === 'string') : [];
  } catch {
    return [];
  }
}

export async function listHiddenApprovalAccounts(adminUid: string): Promise<Set<string>> {
  const localIds = readLocalHiddenAccounts(adminUid);
  try {
    const snapshot = await getDocsFromServer(collection(sharedDb, 'denemeHiddenApprovalAccounts'));
    await Promise.all(localIds.map((uid) => setDoc(hiddenAccountRef(uid), { hiddenAt: serverTimestamp() })));
    if (localIds.length) {
      const synced = new Set(localIds);
      const pending = readLocalHiddenAccounts(adminUid).filter((uid) => !synced.has(uid));
      localStorage.setItem(hiddenListKey(adminUid), JSON.stringify(pending));
    }
    return new Set([...snapshot.docs.map((entry) => entry.id), ...localIds]);
  } catch (error) {
    if (!isPermissionDenied(error)) throw error;
    return new Set(localIds);
  }
}

export async function hideApprovalAccount(adminUid: string, uid: string): Promise<'cloud' | 'device'> {
  try {
    await setDoc(hiddenAccountRef(uid), { hiddenAt: serverTimestamp() });
    return 'cloud';
  } catch (error) {
    if (!isPermissionDenied(error)) throw error;
    localStorage.setItem(hiddenListKey(adminUid), JSON.stringify([...new Set([...readLocalHiddenAccounts(adminUid), uid])]));
    return 'device';
  }
}

export async function listDenemeAccounts(adminUid: string): Promise<DenemeAccount[]> {
  const snapshot = await getDocsFromServer(collection(sharedDb, 'users'));
  const accounts = snapshot.docs.filter((entry) =>
    entry.id !== adminUid && ['student', 'teacher'].includes(entry.data().role));
  const contacts = await Promise.all(accounts.map((entry) => getDocFromServer(contactDocument(entry.id))));

  return accounts.map((entry, index): DenemeAccount => ({
    uid: entry.id,
    displayName: entry.data().displayName,
    email: contacts[index].data()?.email ?? '',
    role: entry.data().role,
  })).sort((left, right) => left.displayName.localeCompare(right.displayName, 'tr'));
}

export async function changeDenemeAccountRole(account: DenemeAccount, role: AccountRole) {
  await runTransaction(sharedDb, async (transaction) => {
    const profile = await transaction.get(accountDocument(account.uid));
    const administrator = await transaction.get(doc(sharedDb, 'admins', account.uid));
    const contact = await transaction.get(contactDocument(account.uid));
    if (administrator.exists() || contact.data()?.email === administratorEmail) {
      throw new Error('Yönetici hesabının rolü buradan değiştirilemez.');
    }
    if (profile.data()?.role !== account.role || (contact.data()?.email ?? '') !== account.email) {
      throw new Error('Hesap bilgileri değişti. Listeyi yenileyip tekrar deneyin.');
    }
    if (role === 'student') {
      const legacy = await transaction.get(doc(sharedDb, 'denemeLegacyTeachers', account.uid));
      if (legacy.exists()) throw new Error('Bu hesabın eski arşivden gelen öğretmen yetkisi var.');
    }
    transaction.update(profile.ref, { role, updatedAt: serverTimestamp() });
  });
}

export async function readStudentResults(uid: string): Promise<StudentProfile | null> {
  const link = await getDocFromServer(linkDocument(uid));
  if (!link.exists()) return null;
  const student = await getDocFromServer(studentDocument(link.data().studentId));
  if (!student.exists()) return null;
  const { numara, name, sinif, exams } = student.data();
  if (!Array.isArray(exams)) throw new Error('Öğrenci kaydı okunamadı.');
  return { id: student.id, numara, name, sinif, exams };
}

export async function linkDenemeStudent(uid: string, student: StudentProfile) {
  const snapshot = await getDocFromServer(studentDocument(sanitizeFirestoreId(student.id, 'stu')));
  const record = snapshot.data();
  if (!record || record.numara !== student.numara || record.name !== student.name) {
    throw new Error('Öğrenci ortak arşivde bulunamadı. Önce güncel arşivi ortak buluta yedekleyin veya buluttan geri yükleyin.');
  }
  await setDoc(linkDocument(uid), {
    studentId: snapshot.id,
    studentNumber: record.numara,
    studentName: record.name,
  });
}

export async function unlinkDenemeStudent(uid: string, student: StudentProfile) {
  const ref = linkDocument(uid);
  await runTransaction(sharedDb, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.data()?.studentId !== sanitizeFirestoreId(student.id, 'stu')) {
      throw new Error('Bu hesap seçili öğrenciye bağlı değil.');
    }
    transaction.delete(ref);
  });
}
