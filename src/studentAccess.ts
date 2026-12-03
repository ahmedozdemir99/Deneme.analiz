import type { User } from 'firebase/auth';
import { collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp, setDoc } from 'firebase/firestore';
import { sharedDb } from './firebase';
import type { StudentProfile } from './types/exam';
import { sanitizeFirestoreId } from './utils/cloudBackup';

const archiveId = 'bilge_ortak_arsiv';
export const administratorEmail = 'ahmedkadiri99@gmail.com';

type AccountRole = 'student' | 'teacher';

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

export async function readDenemeAccess(user: User): Promise<DenemeAccess> {
  const config = await getDocFromServer(doc(sharedDb, 'denemeAccessConfig', 'studentPortal'));
  if (config.data()?.enabled !== true) {
    throw new Error('Öğrenci portalı bulutta etkin değil.');
  }

  if (user.email === administratorEmail) return { role: 'admin' };
  const [profileRole, admin, legacy] = await Promise.all([
    registerAccount(user),
    getDocFromServer(doc(sharedDb, 'admins', user.uid)),
    getDocFromServer(doc(sharedDb, 'denemeLegacyTeachers', user.uid)),
  ]);
  if (admin.exists()) return { role: 'admin' };
  return { role: legacy.exists() ? 'teacher' : profileRole, profileRole };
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

  return runTransaction(sharedDb, async (transaction) => {
    const profile = await transaction.get(profileRef);
    const contact = await transaction.get(contactRef);
    if (!profile.exists()) {
      transaction.set(profileRef, {
        uid: user.uid,
        displayName: name.length >= 2 ? name : 'Google kullanıcısı',
        role: 'student',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (email.length >= 3 && email.length <= 160 && contact.data()?.email !== email) {
      transaction.set(contactRef, { ownerId: user.uid, email, updatedAt: serverTimestamp() });
    }
    return profile.data()?.role === 'teacher' ? 'teacher' : 'student';
  });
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
